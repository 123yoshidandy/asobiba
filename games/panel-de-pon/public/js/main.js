import {
    initRenderer, render, setVersusVisible, setFieldVisible, renderOpponent, renderWatchField, showVersusResult, hideVersusResult, setSoundToggle, showNetNotice
} from './renderer.js';
import { saveSettings } from './settings.js';
import { initInput, pollInput } from './input.js';
import { doLayout } from './layout.js';
import { resetGame, updateGame, gameState, receiveGarbage, getSnapshot, serializeGame, restoreGame } from './game.js';
import { saveResume, loadResume, clearResume } from './resume.js';
import { createCpuMatch } from './cpu-match.js';
import { createSeed } from './random.js';
import { showTitle } from './title.js';
import { showHelp, showConfirm, isHelpOpen } from './help.js';
import { showOnlineEntry, showRoomList, isRoomListShown, getInvitedRoomCode, clearInvite, showLobby, showWatchList, showWatch, setOnlineMessage, hideOnline } from './lobby.js';
import NetplayClient from './netplay/netplay-client.mjs';
import { recordResult } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import { shouldResendLose, canAbort } from './online-rules.js';
import { playEventSounds, playResult, setSoundSettings, startBgm, stopBgm } from './music.js';
import { FRAME_MS, SNAPSHOT_INTERVAL } from './constants.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 動きの速さ：画面の切り替え（タイトルのフェード・結果表示のぼかし）の長さに倍率を掛ける
const applyMotionScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
applyMotionScale();
Motion.onSpeedChange(applyMotionScale);

// 保存を断る設定の端末では、localStorage を参照するだけで例外になる（控えなしで遊べるようにする）
const resumeStore = (() => {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
})();

// タブ復帰時などに1回の描画で進めるフレーム数の上限
const MAX_FRAMES_PER_TICK = 5;
const COUNTDOWN_FRAMES = 180; // 対戦開始前のカウントダウン（3秒）
const SAVE_FRAMES = 60; // 対戦の盤面を端末に控える間隔（約1秒）
const RESUME_COUNTDOWN_FRAMES = 120; // 控えから続けるときのカウントダウン（2秒）
const GUARD_MS = 450; // 「もう一度押すと中止」に替わった直後の、指やマウスの押し直しは無視する

// 'title' | 'playing' | 'gameover'（CPU 対戦）
// | 'online'（オンライン対戦の入口・部屋の画面） | 'versus'（対戦中） | 'versus-end'（結果待ち・勝敗の表示）
let scene = 'title';
let initialized = false;
let looping = false;
let lastTime = 0;
let pendingTime = 0;
let settings = null; // タイトル画面で選んだ設定
let paused = false; // CPU 対戦で、遊び方や確認の画面を開いているか、画面が裏にあって止めている
let drawnStill = false; // 止めている間の絵を、もう描いたか

// CPU 対戦
let cpuMatch = null; // 自分と CPU の盤面（cpu-match.js）
let cpuWins = [0, 0]; // タイトルから続けて遊んだ勝ち数（自分・CPU）
let cpuSeed = null; // 今の CPU 対戦のシード（記録の id に使う）

// オンライン対戦
let net = null; // サーバーとの通信（NetplayClient）
let lobby = null; // 最後に届いた部屋の状態（lobby.seat が自分の席）
let matchId = null; // 遊んでいる（遊んだ）対戦の番号
let resumedMatchId = null; // つなぎ直したときに進んでいた対戦の番号（途中から始めない）
let resuming = false; // 参加した直後で、まだ部屋の状態が届いていない
let lastState = null; // 最後に届いた自分のビュー { matchId, view }
let winsById = {}; // 参加者の id ごとの通算の勝ち数
let lastError = ''; // 勝敗の画面に出すエラー
let connectionLost = false; // サーバーとの接続が切れている
let heldAttacks = []; // 自分か相手の接続が切れていて、まだ送っていない攻撃
const HELD_CELLS = 36; // ためる攻撃の上限（マス数。盤の半分）。戻ったとたんに盤が埋まらないように、超えた分は送らない
let pendingLose = null; // ゲームオーバーを伝えて、結果がまだ届いていない対戦の番号
let abortArmed = false; // 「対戦をやめる」を1回押した
let guardUntil = 0;
let shownAbortable = false; // 部屋の画面に「対戦をやめる」を出しているか
let countdown = 0; // 対戦開始までの残りフレーム数
let opponentSnapshot = null; // 相手から届いたフィールドの様子
let resultTitle = null; // 表示中の勝敗（'WIN' など）

// 観戦
let watchFields = []; // 観戦の画面の canvas（席の順）
let watchSnapshots = [null, null]; // 席ごとに、届いたフィールドの様子
let watchMatchId = null; // watchSnapshots がどの対戦のものか

// ===== 共通 =====

// 描画・入力の初期化（最初の1回だけ）
function ensureSetup() {
    if (initialized) return;
    initialized = true;
    const canvas = initRenderer({ onRematch: rematch, onBackToRoom: backToRoom, onHome: goHome, onSound: toggleSound, onHelp: openHelp, onAbort: pressAbort });
    doLayout('solo');
    setFieldVisible(false); // 対戦を始めるまでは出さない（オンライン対戦の入口・部屋の画面の後ろに見えてしまう）
    window.addEventListener('resize', () => {
        doLayout();
        drawnStill = false;
        if (!looping) drawFrame(); // 大きさを変えると盤が消えるので、止まっていれば描き直す
    });
    // 切れてからの時間がたつと「対戦をやめる」を出すので、ときどき見直す
    setInterval(refreshAbort, 1000);
    initInput(canvas);
}

function applySoundSettings() {
    setSoundSettings({ effects: settings.sound === 'on', bgm: settings.bgm === 'on' });
    setSoundToggle(settings.sound === 'on' || settings.bgm === 'on');
}

// プレイ中の「サウンド」。BGM と効果音をまとめて ON/OFF し（どちらかが鳴っていれば両方消す）、タイトルの設定にも残す
function toggleSound() {
    const on = !(settings.sound === 'on' || settings.bgm === 'on');
    settings.sound = settings.bgm = on ? 'on' : 'off';
    saveSettings(settings);
    applySoundSettings();
}

function openTitle(notice = '') {
    scene = 'title';
    paused = false;
    cpuMatch = null;
    if (initialized) {
        setFieldVisible(false);
        setVersusVisible(false);
    }
    showTitle({ onSolo: startSolo, onOnline: openOnline, notice });
}

// プレイ中の「遊び方」。CPU 対戦なら閉じるまで止める（オンライン対戦は止められない）
function openHelp() {
    pause();
    showHelp({ versus: scene === 'versus' || scene === 'versus-end', onClose: resume });
}

// プレイ中の「ホーム」。ゲームオーバー後ならそのまま、遊んでいる途中なら確かめてからタイトルへ戻る
function goHome() {
    if (scene === 'gameover') {
        openTitle();
    } else if (scene === 'playing') {
        pause();
        showConfirm({
            title: 'タイトルに戻りますか？',
            text: '今のゲームは終わります',
            yes: 'タイトルへ',
            no: '続ける',
            onYes: () => {
                stopBgm();
                openTitle();
            },
            onNo: resume
        });
    } else if (scene === 'versus' || scene === 'versus-end') {
        showConfirm({
            title: '部屋を出てタイトルに戻りますか？',
            text: scene === 'versus' ? '対戦の途中で部屋を出ると負けになります' : '',
            yes: '部屋を出る',
            no: 'キャンセル',
            onYes: leaveOnline
        });
    }
}

function pause() {
    if (scene === 'playing') paused = true;
}

function resume() {
    // すぐに動き出さないように、カウントダウンを挟む
    if (paused && scene === 'playing') countdown = COUNTDOWN_FRAMES;
    paused = false;
    pollInput(); // 止めている間の入力は捨てる
}

// ゲームループを動かす（すでに動いていれば何もしない）
function startLoop() {
    lastTime = performance.now();
    pendingTime = 0;
    drawnStill = false;
    if (looping) return;
    looping = true;
    requestAnimationFrame(tick);
}

// ゲームループ。表示のリフレッシュレートに関係なく FRAME_MS ごとに1フレーム進める
function tick(now) {
    pendingTime += Math.min(now - lastTime, FRAME_MS * MAX_FRAMES_PER_TICK);
    lastTime = now;
    for (; pendingTime >= FRAME_MS; pendingTime -= FRAME_MS) {
        if (scene === 'playing' && !paused) stepCpuMatch();
        else if (scene === 'versus') stepVersus();
    }

    // 一時停止中は絵が変わらないので、描き直さない（電池を使わない）
    const still = scene === 'playing' && paused;
    if (!still || !drawnStill) drawFrame();
    drawnStill = still;

    if (scene === 'playing' || scene === 'versus' || scene === 'versus-end') {
        requestAnimationFrame(tick);
    } else {
        looping = false;
    }
}

function drawFrame() {
    if ((scene === 'playing' || scene === 'gameover') && cpuMatch) {
        render(cpuMatch.player, { countdown: Math.ceil(countdown / 60) });
        renderOpponent(cpuMatch.cpuSnapshot(), { name: 'CPU', connected: true });
    } else if (scene === 'versus' || scene === 'versus-end') {
        render(gameState, { countdown: Math.ceil(countdown / 60) });
        renderOpponent(opponentSnapshot, opponentInfo());
    }
}

// CPU 対戦は、画面が裏にある間は止める（戻ったら、カウントダウンしてから再開）
document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else if (paused && !isHelpOpen()) resume();
});
// 窓が見えたまま操作がほかに移ったときも止める
window.addEventListener('blur', pause);
window.addEventListener('focus', () => { if (paused && !isHelpOpen()) resume(); });

// ===== CPU 対戦 =====

// タイトルの「CPU対戦」。CPU の強さは難易度で決まる
function startSolo(selected) {
    settings = selected;
    cpuWins = [0, 0];
    ensureSetup();
    startCpuMatch();
}

// 新しい試合を始める（「もう一度」も同じ）。盤面の並びは毎回変える
function startCpuMatch() {
    cpuSeed = createSeed();
    cpuMatch = createCpuMatch({ settings, seed: cpuSeed });
    hideVersusResult();
    setVersusVisible(true);
    doLayout('versus');
    applySoundSettings();
    startBgm();
    pollInput(); // 開始前の入力は捨てる
    scene = 'playing';
    paused = false;
    countdown = COUNTDOWN_FRAMES;
    resultTitle = null;
    // 新しい盤面を描いてから見せる（前の盤面や空のフィールドが一瞬見えないように）
    render(cpuMatch.player, { countdown: Math.ceil(countdown / 60) });
    renderOpponent(cpuMatch.cpuSnapshot(), { name: 'CPU', connected: true });
    setFieldVisible(true);
    startLoop();
}

const RESULT_DELAY_MS = 900; // 決着から、CPU 対戦の結果を出すまで

function stepCpuMatch() {
    if (countdown > 0) {
        countdown--;
        pollInput(); // カウントダウン中の操作は捨てる
        return;
    }
    const loser = cpuMatch.step(pollInput());
    playEventSounds(cpuMatch.player.events);
    if (!loser) return;
    scene = 'gameover';
    stopBgm();
    if (loser === 'cpu') cpuWins[0]++;
    if (loser === 'player') cpuWins[1]++;
    resultTitle = loser === 'cpu' ? 'WIN' : loser === 'player' ? 'LOSE' : 'DRAW';
    // ログインしていれば、結果を記録する（オンライン対戦はサーバーが記録する。id は盤面のシードから作り、同じ対戦を2回数えない）
    recordResult({ game: 'panel-de-pon', id: `panel-de-pon-${cpuSeed}`, outcome: resultTitle === 'WIN' ? 'win' : resultTitle === 'LOSE' ? 'loss' : 'draw' });
    playResult(resultTitle);
    // 最後の盤が見えるよう、少し間を置いてから結果を出す
    const match = cpuMatch;
    const title = resultTitle;
    setTimeout(() => {
        if (scene === 'gameover' && cpuMatch === match) showVersusResult(title, `${cpuWins[0]} - ${cpuWins[1]}`, { labels: { rematch: 'もう一度', room: 'タイトルへ' } });
    }, RESULT_DELAY_MS);
}

// ===== オンライン対戦 =====

function openOnline(selected) {
    settings = selected;
    ensureSetup();
    scene = 'online';
    showEntry();
    const serverUrl = getServerUrl();
    if (!serverUrl) {
        setOnlineMessage('オンライン対戦のサーバーが準備中です');
        return;
    }
    if (!net) createNet(serverUrl);
    // 読み込み直す前に入っていた部屋があれば、そこに戻る（別の部屋の招待で開いたときは、招待を優先する）
    const saved = net.session?.roomCode;
    const invited = getInvitedRoomCode();
    if (saved && (!invited || invited === saved)) returnToRoom();
    else findRooms();
}

// 前の部屋に戻る。もう入れなければ、一覧を出して理由を書く
async function returnToRoom() {
    setOnlineMessage('前の部屋に戻っています…');
    try {
        await net.enterSavedRoom();
    } catch (error) {
        if (scene !== 'online') return;
        if (error.fromServer) clearInvite();
        showEntry();
        findRooms();
        setOnlineMessage(error.message);
    }
}

function createNet(serverUrl) {
    net = new NetplayClient({ serverUrl, storageKey: 'panel-de-pon.online' });
    net.on('joined', () => { resuming = true; });
    net.on('lobby', receiveLobby);
    net.on('state', receiveState);
    net.on('relay', receiveRelay);
    net.on('error', ({ message }) => {
        lastError = message;
        if (scene === 'online') setOnlineMessage(message);
        if (scene === 'versus-end') updateResult();
    });
    net.on('connection', (connected) => {
        connectionLost = !connected;
        if (!connected && scene === 'online') setOnlineMessage('接続が切れました。つなぎ直しています…');
        updateNetNotice();
    });
}

// オンライン対戦の入口（名前・部屋を作る・参加できる部屋の一覧。招待URLで開いたときは、その部屋に参加する）
function showEntry() {
    showOnlineEntry({
        onCreate: (name) => connectAnd(() => net.createRoom(name)),
        onJoin: joinRoom,
        onRefresh: findRooms,
        onBack: leaveOnline
    });
}

// 参加できる部屋の一覧を取って出す（入口を開いたときと「一覧を更新」を押したときだけ取る）
async function findRooms() {
    if (!net || !isRoomListShown()) return;
    showRoomList(null);
    try {
        const rooms = await net.listRooms();
        // 対戦中の部屋（観戦できるもの）も取る。取れなくても、入口は使える
        const watchable = rooms.spectatable ? await net.listRooms({ spectate: true }).catch(() => []) : [];
        if (scene === 'online' && isRoomListShown()) {
            showRoomList(rooms);
            showWatchList(watchable);
        }
    } catch (error) {
        if (scene === 'online' && isRoomListShown()) {
            showRoomList([]);
            setOnlineMessage(error.message);
        }
    }
}

// 一覧の部屋か、招待URLの部屋に入る。押すまでに始まった・満員になった・消えた部屋なら、一覧を取り直して理由を出す
async function joinRoom(roomCode, name, spectate = false) {
    if (!net) return;
    setOnlineMessage('接続しています…');
    try {
        await net.enterRoom(roomCode, name, { spectate });
    } catch (error) {
        // 招待の部屋に入れなければ、URL から外して、ふだんの入口（一覧）に戻す
        if (error.fromServer && roomCode === getInvitedRoomCode()) {
            clearInvite();
            showEntry();
        }
        if (['already_started', 'room_full', 'room_not_found'].includes(error.code)) findRooms();
        setOnlineMessage(error.message);
    }
}

async function connectAnd(action) {
    if (!net) return;
    setOnlineMessage('接続しています…');
    try {
        await action();
    } catch (error) {
        setOnlineMessage(error.message);
    }
}

// 部屋を出てタイトルへ戻る
function leaveOnline() {
    clearResume(resumeStore);
    // 一覧を見ただけで部屋に入っていなければ、接続を閉じるだけにする（退出を送ると「部屋に入っていません」が返る）
    if (net?.isInRoom() || net?.session) net.leave();
    else net?.close();
    clearInvite();
    net = null;
    lobby = null;
    matchId = null;
    heldAttacks = [];
    pendingLose = null;
    connectionLost = false;
    showNetNotice('');
    lastState = null;
    winsById = {};
    watchFields = [];
    watchSnapshots = [null, null];
    watchMatchId = null;
    hideOnline();
    setVersusVisible(false);
    stopBgm();
    openTitle();
}

// 相手の接続がしばらく切れたままか（切れた時刻はサーバーの時計）
const abortable = () => lobby?.status === 'playing' && canAbort(lobby.players, mySeat(), net?.serverNow() ?? 0);

function refreshAbort() {
    if (!net || !lobby || lobby.spectator) return;
    if (scene === 'versus') updateNetNotice();
    else if (scene === 'online' && lobby.status === 'playing' && abortable() !== shownAbortable) showRoom();
}

// 戻せないので2回押しにする（detail が 0 のキーボードは、直後でも通す）
function pressAbort(event) {
    if (event.detail > 0 && performance.now() < guardUntil) return;
    if (!abortable()) return;
    if (!abortArmed) {
        abortArmed = true;
        guardUntil = performance.now() + GUARD_MS;
        if (scene === 'online') showRoom();
        updateNetNotice();
        return;
    }
    abortArmed = false;
    net.send('abort', { matchId: lobby.matchId });
}

function showRoom() {
    shownAbortable = abortable();
    if (!shownAbortable) abortArmed = false;
    showLobby({
        abortable: shownAbortable,
        abortArmed,
        lobby,
        isHost: net.isHost(),
        winsOf: (id) => winsById[id] ?? 0,
        onStart: () => net.start(),
        onLeave: leaveOnline,
        onAbort: pressAbort,
        onBackToLobby: () => net.backToLobby()
    });
}

// 観戦の画面を出し直して、届いている盤を描く
function showSpectating() {
    const current = lastState?.matchId === lobby.matchId;
    watchFields = showWatch({
        lobby,
        winsOf: (id) => winsById[id] ?? 0,
        loser: current && lobby.status !== 'lobby' ? lastState.view.loser : null,
        onLeave: leaveOnline
    });
    watchFields.forEach((field, seat) => renderWatchField(field, watchSnapshots[seat]));
}

function receiveLobby(received) {
    lobby = received;
    // 観戦者は、観戦の画面を出すだけ（盤は進めない）
    if (lobby.spectator) {
        resuming = false;
        connectionLost = false;
        if (lobby.matchId !== watchMatchId) {
            watchMatchId = lobby.matchId;
            watchSnapshots = [null, null];
        }
        if (scene === 'online') showSpectating();
        return;
    }
    // つなぎ直したとき、すでに進んでいた対戦は途中から始めない（届く state で盤面を作り直さない）
    if (resuming) {
        resuming = false;
        resumedMatchId = lobby.status === 'lobby' || lobby.matchId === matchId ? null : lobby.matchId;
    }
    // 切れていて届かなかった負けは、つながって部屋の状態が届いたら送り直す
    connectionLost = false;
    if (shouldResendLose(pendingLose, lobby)) sendLose();
    else if (lobby.status !== 'playing') pendingLose = null;
    if (lobby.status !== 'playing') clearResume(resumeStore);
    updateNetNotice();
    if (scene === 'online' && !resumeVersus()) showRoom();
    else if (scene === 'versus-end' || scene === 'versus') {
        // 相手が「部屋に戻る」を押した
        if (lobby.status === 'lobby') {
            enterRoom();
        } else {
            if (lobby.status === 'ended') showResultIfEnded();
            if (scene === 'versus-end') updateResult();
        }
    }
}

// 自分のビュー（対戦の開始・勝敗）が届いた。
// 対戦が終わるときは、勝敗の state が先、status: 'ended' の lobby があとに届く
function receiveState({ matchId: id, view }) {
    lastState = { matchId: id, view };
    view.ids.forEach((playerId, i) => { winsById[playerId] = view.wins[i]; });
    if (lobby?.spectator) {
        if (scene === 'online') showSpectating();
        return;
    }
    if (lobby?.status === 'playing' && view.loser === null && id !== matchId && id !== resumedMatchId) {
        startVersus(id, view.seed);
    } else if (view.loser !== null || lobby?.status === 'ended') {
        showResultIfEnded();
    } else if (scene === 'online' && lobby && !resumeVersus()) {
        showRoom();
    }
}

// 遊んでいた対戦が終わっていれば、勝敗を表示する（中止は loser が null のまま lobby で終わりが分かる）
function showResultIfEnded() {
    if (scene !== 'versus' && scene !== 'versus-end') return;
    if (lastState?.matchId !== matchId) return;
    if (lastState.view.loser !== null || lobby?.status === 'ended') receiveResult(lastState.view.loser);
}

const mySeat = () => lobby?.seat ?? 0;
const opponent = () => lobby?.players.find(player => player.seat !== mySeat()) ?? null;

// 相手の名前と接続状況
function opponentInfo() {
    const player = opponent();
    return { name: player?.name ?? '', connected: Boolean(player?.connected) };
}

function scoreText() {
    const me = lobby?.players[mySeat()];
    const other = opponent();
    return me && other ? `${winsById[me.id] ?? 0} - ${winsById[other.id] ?? 0}` : '';
}

function startVersus(id, seed) {
    matchId = id;
    heldAttacks = [];
    pendingLose = null;
    lastError = '';
    hideOnline();
    hideVersusResult();
    setVersusVisible(true);
    doLayout('versus');
    resetGame(settings, { mode: 'versus', seed });
    applySoundSettings();
    startBgm();
    pollInput();
    scene = 'versus';
    countdown = COUNTDOWN_FRAMES;
    opponentSnapshot = null;
    resultTitle = null;
    saveVersus();
    render(gameState, { countdown: Math.ceil(countdown / 60) });
    renderOpponent(null, opponentInfo());
    setFieldVisible(true);
    startLoop();
}

// 控えを見分ける対戦の情報
function resumeMatch() {
    return { room: net?.session?.roomCode, matchId, seed: lastState?.view.seed, playerId: lastState?.view.ids[mySeat()] };
}

// 自分の盤面を控える。lost はゲームオーバーになって結果を待っている印
function saveVersus(lost = false) {
    saveResume(resumeStore, resumeMatch(), serializeGame(), lost);
}

// 読み込み直して戻った対戦を、控えた盤面から続ける。控えがない・壊れている・別の対戦なら false
function resumeVersus() {
    if (scene !== 'online' || lobby?.status !== 'playing' || lobby.matchId !== resumedMatchId) return false;
    if (lastState?.matchId !== resumedMatchId || lastState.view.loser !== null) return false;
    const { seed, ids } = lastState.view;
    const saved = loadResume(resumeStore, { room: net.session?.roomCode, matchId: resumedMatchId, seed, playerId: ids[mySeat()] });
    if (!saved || !restoreGame(saved.state)) return false;
    matchId = resumedMatchId;
    resumedMatchId = null;
    lastError = '';
    resultTitle = null;
    opponentSnapshot = null;
    hideOnline();
    hideVersusResult();
    setVersusVisible(true);
    doLayout('versus');
    gameState.settings = { ...gameState.settings, sound: settings.sound, bgm: settings.bgm };
    applySoundSettings();
    pollInput();
    if (saved.lost) {
        // ゲームオーバーのあとに読み込み直した。負けを伝え直す
        scene = 'versus-end';
        countdown = 0;
        pendingLose = matchId;
        sendLose();
    } else {
        scene = 'versus';
        countdown = RESUME_COUNTDOWN_FRAMES;
        startBgm();
    }
    render(gameState, { countdown: Math.ceil(countdown / 60) });
    renderOpponent(null, opponentInfo());
    setFieldVisible(true);
    updateNetNotice();
    startLoop();
    return true;
}

// 画面を離れる・読み込み直す直前にも控える
function saveOnLeave() {
    if (scene === 'versus') saveVersus();
}
window.addEventListener('pagehide', saveOnLeave);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveOnLeave(); });

function stepVersus() {
    if (countdown > 0) {
        countdown--;
        pollInput(); // カウントダウン中の操作は捨てる
        return;
    }
    const gameOver = updateGame(pollInput());
    playEventSounds(gameState.events);
    for (const event of gameState.events) {
        if (event.type === 'attack' && heldAttacks.flat().reduce((sum, p) => sum + p.width * p.height, 0) < HELD_CELLS) heldAttacks.push(event.pieces);
    }
    // 切れている間に送ると捨てられるので、両方がつながっているときに送る
    if (heldAttacks.length && net?.isReady() && opponent()?.connected !== false) {
        for (const data of heldAttacks.splice(0)) net.send('relay', { kind: 'attack', data });
    }
    if (gameOver || gameState.counter % SNAPSHOT_INTERVAL === 0) {
        net?.send('relay', { kind: 'snapshot', data: getSnapshot() });
    }
    if (gameOver) {
        // 負けをサーバーに伝え、結果が届くのを待つ
        scene = 'versus-end';
        stopBgm();
        playResult('LOSE');
        pendingLose = matchId;
        saveVersus(true);
        sendLose();
        updateNetNotice();
    } else if (gameState.counter % SAVE_FRAMES === 0 || gameState.events.some(event => event.type === 'attack')) {
        // 攻撃した直後も控える（読み込み直して、同じ攻撃を送り直せないように）
        saveVersus();
    }
}

// 負けを伝える。対戦の番号を添えるので、終わった対戦や次の対戦には数えられない
function sendLose() {
    net?.send('lose', { matchId: pendingLose });
}

// 対戦の画面に出す接続の知らせ
function updateNetNotice() {
    const playing = scene === 'versus' || scene === 'versus-end';
    const gone = scene === 'versus' && lobby?.status === 'playing' && opponent()?.connected === false;
    const offer = gone && !connectionLost && abortable();
    if (!offer && scene !== 'online') abortArmed = false;
    const text = !playing ? ''
        : connectionLost ? '接続が切れました。つなぎ直しています…'
            : gone ? '相手の接続が切れています'
                : scene === 'versus-end' && !resultTitle ? '結果を待っています…' : '';
    showNetNotice(text, offer ? (abortArmed ? 'もう一度押すと中止' : '対戦をやめる（勝ち負けなし）') : '');
}

function receiveRelay({ kind, data, from }) {
    if (lobby?.spectator) {
        if (kind !== 'snapshot' || (from !== 0 && from !== 1)) return;
        watchSnapshots[from] = data;
        if (watchFields[from]) renderWatchField(watchFields[from], data);
        return;
    }
    if (scene !== 'versus' && scene !== 'versus-end') return;
    if (kind === 'attack' && scene === 'versus' && Array.isArray(data)) {
        receiveGarbage(data);
        saveVersus(); // 受けたお邪魔ブロックを、読み込み直しで消せないように
    }
    if (kind === 'snapshot') opponentSnapshot = data;
}

function receiveResult(loser) {
    if (resultTitle) return; // 表示済み（つなぎ直したときなどに、もう一度届く）
    if (scene === 'versus') {
        // 相手が先にゲームオーバーになった（または部屋を出た）
        scene = 'versus-end';
        stopBgm();
    }
    resultTitle = loser === null ? '中止' : loser === mySeat() ? 'LOSE' : 'WIN';
    if (resultTitle === 'WIN') playResult('WIN');
    pendingLose = null;
    clearResume(resumeStore);
    updateResult();
    updateNetNotice();
}

// 勝敗の画面を、相手の「もう一度」の状況にあわせて表示し直す
function updateResult() {
    if (!resultTitle) return;
    const me = lobby?.players[mySeat()];
    const other = opponent();
    let note = '';
    let canRematch = true;
    if (!other || other.left) {
        note = '相手が部屋を出ました';
        canRematch = false;
    } else if (!other.connected) {
        note = '相手の接続が切れています';
    } else if (me?.ready) {
        note = '相手を待っています';
        canRematch = false;
    } else if (other.ready) {
        note = '相手が「もう一度」を押しました';
    } else if (lastError) {
        note = lastError;
    }
    showVersusResult(resultTitle, scoreText(), { note, canRematch });
}

// 「もう一度」。2人とも押したら次の対戦が始まる（CPU 対戦では、すぐ次の試合を始める）
function rematch() {
    if (scene === 'gameover') {
        startCpuMatch();
        return;
    }
    if (scene !== 'versus-end' || !resultTitle) return;
    lastError = '';
    net?.ready();
}

// 勝敗の表示から部屋の画面へ戻る（相手も部屋に戻る）。CPU 対戦では「タイトルへ」
function backToRoom() {
    if (scene === 'gameover') {
        openTitle();
        return;
    }
    if (scene !== 'versus-end' || !resultTitle) return;
    net?.backToLobby();
    enterRoom();
}

function enterRoom() {
    clearResume(resumeStore);
    setFieldVisible(false);
    setVersusVisible(false);
    stopBgm();
    scene = 'online';
    resultTitle = null;
    showNetNotice('');
    if (lobby) showRoom();
}

// iOS の Safari は touch-action・viewport だけではピンチで拡大するので、ジェスチャーを止める
preventZoom();

// ブラウザの開発者ツールやヘッドレス Chrome での確認用に、今の状態を見られるようにする
window.__app = {
    get scene() { return scene; },
    get settings() { return settings; },
    // 自分の盤面（CPU 対戦では cpuMatch.player、オンライン対戦では game.js の gameState）
    get game() { return cpuMatch && (scene === 'playing' || scene === 'gameover') ? cpuMatch.player : gameState; },
    get cpuMatch() { return cpuMatch; },
    get lobby() { return lobby; }
};

// 招待URLの部屋番号が読めないときは、黙ってふだんのタイトルにしない
const brokenInvite = new URLSearchParams(location.search).has('room') && !getInvitedRoomCode();
openTitle(brokenInvite ? '招待URLの部屋番号が読めなかったので、部屋に入れませんでした' : '');
if (brokenInvite) clearInvite();

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
