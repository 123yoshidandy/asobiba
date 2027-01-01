/**
 * 起動と画面の切り替え（scene：title / game / decks / editor / best。オンラインの入口とロビーは共通の NetplayLobby が重ねて出す）
 */

import { say } from './announce.js';
import { DECKS, expandDeck } from './decks.js';
import { resolveCardId } from './card-data.js';
import { createDeckStore, DECKS_KEY } from './deck-store.js';
import { deckProblem, mainEnergyType } from './deck-builder.js';
import LocalGameController, { loadSavedCpuGame, peekSavedCpuGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { CPU_LEVELS, CPU_LEVEL_LABELS, mountLevelNote } from './cpu-levels.js';
import { notifyBrokenSave, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { attachOnlineExtras, CPU_STEP_DELAY_MS } from './online-extras.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import GameScreen from './ui/game-screen.js';
import { cardFace } from './ui/card-view.js';
import { unlockSound } from './sound.js';
import { closeOnBackdrop, showDeckPicker, showConfirm } from './ui/sheets.js';
import { loadCachedSharedDecks, fetchSharedDecks } from './shared-decks.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const $ = id => document.getElementById(id);
const STORAGE_KEY = 'pokemon-card-game:settings';
const START_KEY = `${STORAGE_KEY}.start`;
const SCENES = ['title', 'game', 'decks', 'editor', 'best'];

// 共有デッキ（構築済みデッキを変えた内容と、作った共有デッキ）は、前に受け取ったものを先に使い、起動したらサーバーから取り直す
loadCachedSharedDecks();
const settings = loadSettings();
const deckStore = createDeckStore();
// 戦績は記録しなくなったので、前に保存した分を消す
try {
    localStorage.removeItem('pokemon-card-game:stats');
} catch {
    // 保存できない環境では何もしない
}
let scene = 'title';
let matchId = null;     // 表示しているオンライン対戦
let tryingDeckId = null; // デッキ編集の「CPU と試す」で試しているデッキ
let toastTimer = null;

const screen = new GameScreen({
    resultButtons: (view) => (view.spectator ? [{ label: '部屋を出る', primary: true, onClick: () => online.leave() }] : isOnlineGame()
        ? [{ label: 'もう一度', primary: true, onClick: () => online.rematch() }] // ロビーを出す（ホストが「ゲーム開始」で再戦する）
        : [
            // デッキ編集の「CPU と試す」から始めたなら、編集にすぐ戻れるように
            ...(tryingDeckId ? [{ label: 'デッキ編集', onClick: () => { screen.stop(); deckScreens.openEditor(tryingDeckId); } }] : [{ label: 'ホーム', onClick: () => showTitle() }]),
            { label: '再戦', primary: true, onClick: () => playAgain() }
        ]),
    // オンラインでホストでなければ、再戦の案内
    resultNote: (view) => (isOnlineGame() && !view.spectator && !online.controller?.isHost() ? 'ホストが開始すると再戦します' : '')
});

// ===== 設定 =====

function loadSettings() {
    const fallback = { deckId: DECKS[0].id, cpuDeckId: '', level: 'normal' };
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        return {
            deckId: typeof saved.deckId === 'string' ? saved.deckId : fallback.deckId,
            cpuDeckId: typeof saved.cpuDeckId === 'string' ? saved.cpuDeckId : '', // CPU のデッキ（空ならおまかせ）
            level: normalizeLevel(saved.level) // CPU の強さ
        };
    } catch {
        return fallback;
    }
}

function saveSettings() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // 保存できない環境でも遊べるようにする
    }
}

// 選んだデッキ（消した・まだ60枚にならないデッキなら、共有デッキの最初のデッキ）
function selectedDeck() {
    const deck = deckStore.find(settings.deckId);
    return deck && !deckProblem(deck) ? deck : DECKS[0];
}

// CPU のデッキ（おまかせ・消した・遊べないデッキなら null）
function selectedCpuDeck() {
    const deck = settings.cpuDeckId ? deckStore.find(settings.cpuDeckId) : null;
    return deck && !deckProblem(deck) ? deck : null;
}

// デッキ構築と最強のデッキの画面は、開くときに読む（最初の画面には要らない）
let deckScreens = null;
let bestDecks = null;
let loadingDecks = null;

function createDeckScreens(DeckScreens, BestDecksScreen) {
    deckScreens = new DeckScreens(deckStore, {
        show: next => setScene(next),
        onDeleted: deckId => {
            if (settings.cpuDeckId === deckId) settings.cpuDeckId = '';
            if (settings.deckId === deckId) settings.deckId = DECKS[0].id;
            saveSettings();
        },
        // 作ったデッキを共有デッキにしたら、選んでいたデッキを共有デッキに付け替える
        onShared: (deckId, sharedId) => {
            if (settings.cpuDeckId === deckId) settings.cpuDeckId = sharedId;
            if (settings.deckId === deckId) settings.deckId = sharedId;
            saveSettings();
        },
        toast: message => toast(message),
        // 一覧の先頭の「最強のデッキ」
        onOpenBest: () => bestDecks.open(),
        // デッキ編集の「CPU と試す」：そのデッキを選んで、CPU 戦を始める
        onTry: deckId => {
            settings.deckId = deckId;
            saveSettings();
            startCpuGame();
            tryingDeckId = deckId;
        },
        onBack: () => showTitle()
    });

    // 最強のデッキ：「このデッキを使う」で自分のデッキに保存し、使うデッキにする
    bestDecks = new BestDecksScreen(deckStore, {
        show: next => setScene(next),
        onBack: () => deckScreens.showList(),
        onUse: (deckId, name) => {
            settings.deckId = deckId;
            saveSettings();
            toast(deckStore.saved() ? `「${name}」を自分のデッキに保存して、使うデッキにしました`
                : `この端末には保存できません。「${name}」は、画面を閉じると消えます`);
        },
        toast: message => toast(message)
    });
}

function loadDeckScreens() {
    loadingDecks ??= Promise.all([import('./ui/deck-screen.js'), import('./ui/best-decks.js')])
        .then(([decks, best]) => createDeckScreens(decks.default, best.default));
    return loadingDecks;
}

// 読み込めなかったときは、読み直すか聞く（失敗した import はブラウザが覚えるので、ページごと読み直す）
function askReload() {
    showConfirm($('confirm'), { title: '読み込めませんでした', yesLabel: 'もう一度読み込む', onYes: () => location.reload() });
}

async function openDecks() {
    if (!deckScreens) toast('読み込み中…');
    try {
        await loadDeckScreens();
    } catch (error) {
        console.error(error);
        askReload();
        return;
    }
    $('toast').hidden = true;
    if (scene === 'title') deckScreens.showList(); // 読んでいる間にほかの画面へ移っていたら、何もしない
}

function deckChoices() {
    return [...deckStore.custom(), ...deckStore.all().filter(deck => deck.shared)].map(deck => ({
        id: deck.id,
        name: deck.name,
        problem: deckProblem(deck),
        // 構築済みデッキは、戦い方の1行と難しさ（★1〜3）
        note: deck.summary ? `${'★'.repeat(deck.level)}${'☆'.repeat(3 - deck.level)} ${deck.summary}` : ''
    }));
}

// CPU のデッキを選ぶ（おまかせ：自分のデッキとタイプの違う共有デッキからランダム）
function openCpuDeckPicker() {
    showDeckPicker($('deck-picker'), {
        title: '相手のデッキ',
        any: 'おまかせ',
        decks: deckChoices(),
        currentId: selectedCpuDeck()?.id ?? '',
        onPick: deckId => {
            settings.cpuDeckId = deckId;
            saveSettings();
            renderDeckSelect();
        },
        onBuild: openDecks
    });
}

function openDeckPicker() {
    showDeckPicker($('deck-picker'), {
        decks: deckChoices(),
        currentId: selectedDeck().id,
        onPick: deckId => {
            settings.deckId = deckId;
            saveSettings();
            renderDeckSelect();
        },
        onBuild: openDecks
    });
}

// ほかのタブがデッキを書いたら読み直す（タイトルと一覧は描き直す。編集中・対戦中の画面は変えない）
window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== DECKS_KEY) return;
    deckStore.reload();
    if (scene === 'title') renderDeckSelect();
    if (scene === 'decks') deckScreens.renderList();
});

// ===== 画面の切り替え =====

function setScene(next) {
    scene = next;
    SCENES.forEach(name => { $(name === 'title' ? 'screen-title' : `${name}-screen`).hidden = scene !== name; });
}

function toast(message) {
    const element = $('toast');
    say(message);
    element.textContent = message;
    element.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { element.hidden = true; }, 2600);
}

function renderDeckSelect() {
    const name = selectedDeck().name;
    document.querySelectorAll('[data-open-deck-picker]').forEach(button => { button.textContent = name; });
    document.querySelectorAll('[data-open-cpu-deck-picker]').forEach(button => { button.textContent = selectedCpuDeck()?.name ?? 'おまかせ'; });
}

function renderLevel() {
    $('level').innerHTML = CPU_LEVELS.map(level => `<button type="button" role="radio" class="segment-item${level === settings.level ? ' active' : ''}" aria-checked="${level === settings.level}" data-level="${level}">${CPU_LEVEL_LABELS[level]}</button>`).join('');
}

function showTitle() {
    screen.stop();
    renderDeckSelect();
    renderLevel();
    // 途中の CPU 戦があれば「続きから」を出す（「CPU と対戦」は新しく始める）
    $('resume-cpu').hidden = !peekSavedCpuGame();
    $('start-cpu').classList.toggle('btn-primary', $('resume-cpu').hidden);
    $('start-cpu').classList.toggle('btn-secondary', !$('resume-cpu').hidden);
    $('title-art').innerHTML = ['SV6-120', 'M1L-092', 'SV9-061'] // ドラパルトex・メガルカリオex・Nのゾロアークex
        .map((id, index) => `<div class="fan fan-${index}">${cardFace(resolveCardId(id))}</div>`).join('');
    setScene('title');
}

// ===== CPU 対戦 =====

// CPU 戦（人1人）の決着を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
// id はシードから作る（同じ対戦を2回数えない）。決着のあとの更新で何度も送らないよう、送った対戦は覚える
const recordedCpuGames = new Set();
function recordCpuResult(controller) {
    const { winner } = controller.game;
    const id = `pokemon-card-game-${controller.options.seed}`;
    if (winner == null || recordedCpuGames.has(id)) return;
    recordedCpuGames.add(id);
    recordResult({ game: 'pokemon-card-game', id, outcome: winner === 'draw' ? 'draw' : winner === 0 ? 'win' : 'loss' });
}

// 保存した途中の CPU 戦を、記録から作り直して続ける（作り直せなければ、新しく始める）
function resumeCpuGame() {
    const saved = loadSavedCpuGame();
    if (!saved) {
        notifyBrokenSave();
        return showTitle();
    }
    screen.stop();
    let controller;
    try {
        controller = new LocalGameController(saved, { onUpdate: () => { screen.render(); recordCpuResult(controller); }, onError: message => screen.showError(message) });
    } catch (error) {
        console.error(error);
        toast('続きを読み込めませんでした');
        return startCpuGame();
    }
    setScene('game');
    screen.start(controller);
}

// 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
function playAgain() {
    const used = loadStartSettings(START_KEY);
    const chosen = { ...settings };
    if (used) {
        for (const key of ['deckId', 'cpuDeckId']) {
            if (typeof used[key] === 'string') settings[key] = used[key];
        }
        settings.level = normalizeLevel(used.level);
    }
    try {
        startCpuGame();
    } finally {
        Object.assign(settings, chosen);
    }
}

function startCpuGame() {
    saveStartSettings(START_KEY, settings);
    // CPU は、選んだデッキ。おまかせなら、自分のデッキとタイプの違う共有デッキから、ランダムに選ぶ
    const mine = selectedDeck();
    // スタンダードのデッキで遊ぶときは、エクストラの共有デッキは選ばない
    const others = DECKS.filter(deck => (deck.type ?? mainEnergyType(deck)) !== mainEnergyType(mine) && (mine.format === 'extra' || deck.format !== 'extra'));
    const cpu = selectedCpuDeck() ?? (others.length ? others[Math.floor(Math.random() * others.length)] : DECKS[0]);
    screen.stop();
    const controller = new LocalGameController(
        { name: currentUser() || 'あなた', decks: [expandDeck(mine), expandDeck(cpu)], level: settings.level },
        { onUpdate: () => { screen.render(); recordCpuResult(controller); }, onError: message => screen.showError(message) }
    );
    setScene('game');
    screen.start(controller);
}

// ===== オンライン対戦 =====

// 入口とロビーは共通の画面（NetplayLobby）。ここでは、対戦が始まった・更新された・部屋を出た、の知らせを受けて盤面を出す
// 対戦中の部屋では、デッキを決める段階で選んでおいたデッキを送る（online-extras.js）
const isOnlineGame = () => screen.controller?.isOnline === true;

const online = new NetplayLobby({
    title: 'ポケモンカードゲーム',
    game: GAME,
    serverUrl: getServerUrl(),
    cpuStepDelayMs: CPU_STEP_DELAY_MS,
    minPlayers: 2,
    maxPlayers: 2,
    // 観戦者は席がないので、1人目の側から見る（手札は入っていない）
    hydrate: view => (view.viewerId === null ? { ...view, viewerId: 0, spectator: true } : view),
    onStart: controller => {
        attachOnlineExtras(controller, { getDeck: () => expandDeck(selectedDeck()), getFormat: () => selectedDeck().format });
        // 新しい対戦なら画面を作り直す（再接続で同じ対戦に戻ったときは描き直すだけ）
        const lobbyMatchId = controller.lobby?.matchId;
        setScene('game');
        if (!isOnlineGame() || lobbyMatchId !== matchId) {
            matchId = lobbyMatchId;
            screen.stop();
            screen.start(controller);
        } else {
            screen.render();
        }
    },
    onUpdate: () => { if (isOnlineGame()) screen.render(); },
    onPending: () => { if (isOnlineGame()) screen.render(); }, // 操作を送ってから返事が届くまで、二重に送らない
    // 接続が切れている人（CPU を除く）を、対戦画面の情報の欄に出す
    onLobby: lobby => {
        screen.disconnected = new Set(lobby.players.filter(player => !player.connected && !player.isCPU && !player.left).map(player => player.seat));
        if (isOnlineGame()) screen.render();
    },
    onError: message => (scene === 'game' ? screen.showError(message) : toast(message)),
    onExit: () => {
        matchId = null;
        showTitle();
    }
});

// ===== 入力 =====

document.addEventListener('click', event => {
    if (event.target.closest('[data-open-deck-picker]')) openDeckPicker();
    if (event.target.closest('[data-open-cpu-deck-picker]')) openCpuDeckPicker();
});
$('level').addEventListener('click', event => {
    const button = event.target.closest('[data-level]');
    if (!button) return;
    settings.level = normalizeLevel(button.dataset.level);
    saveSettings();
    renderLevel();
});
$('resume-cpu').addEventListener('click', () => {
    tryingDeckId = null;
    resumeCpuGame();
});
$('start-cpu').addEventListener('click', () => {
    tryingDeckId = null;
    startCpuGame();
});
$('open-online').hidden = !online.available; // 配備先がなければ、公開したページでは出さない
$('open-online').addEventListener('click', () => online.open());
$('open-decks').addEventListener('click', openDecks);
['deck-picker', 'confirm'].forEach(id => closeOnBackdrop($(id)));
// 対戦の途中なら、降参するかを確かめる（降参すると決着のダイアログが出て、そこからホームや部屋に戻る）
$('go-home').addEventListener('click', () => {
    const view = screen.view;
    if (!view || view.phase === 'end' || view.spectator || view.viewerId === null || view.viewerId === undefined) return isOnlineGame() ? online.confirmLeave() : showTitle();
    showConfirm($('confirm'), { title: '降参しますか？', yesLabel: '降参する', onYes: () => screen.send({ type: 'concede' }) });
});
// 遊び方の図は、はじめて開くときに描く
let loadingPictures = null;
function openRules() {
    $('rules').showModal();
    if (loadingPictures) return;
    const nodes = $('rules').querySelectorAll('[data-pic]');
    nodes.forEach(node => { node.textContent = '図を読み込み中…'; });
    loadingPictures = import('./help-pictures.js').then(module => module.renderHelpPictures($('rules'))).catch(error => {
        console.error(error);
        nodes.forEach(node => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-secondary btn-small';
            button.textContent = '図を読み込めませんでした。もう一度読み込む';
            button.addEventListener('click', () => location.reload());
            node.replaceChildren(button);
        });
    });
}
['open-help-title', 'open-rules-game'].forEach(id => $(id).addEventListener('click', openRules));
closeOnBackdrop($('rules'));
// 効果音：ブラウザの制限で、画面に触れたときに使えるようにする。ON/OFF は「サウンド」のボタン（music.js）
document.addEventListener('pointerdown', unlockSound, { passive: true });
// 横向きの iPhone は、ノッチのない側にも同じ幅の余白（safe-area-inset）を返す。端末の向きからノッチのある側を調べ、
// style.css でその側だけ余白を取る（ノッチのない側が空いて、盤面が左に寄って見えないように）
// 角度 90 は端末の上（ノッチ）が左、270（iOS の window.orientation では -90）は右
function updateNotchSide() {
    const angle = window.screen.orientation?.angle ?? window.orientation;
    document.documentElement.dataset.notch = angle === 90 ? 'left' : angle === 270 || angle === -90 ? 'right' : '';
}
updateNotchSide();
window.screen.orientation?.addEventListener?.('change', updateNotchSide);
window.addEventListener('orientationchange', updateNotchSide);
// 画面を拡大させない（pwa.mjs。ふつうは style.css の touch-action で止まる。古い iOS は2本指の操作を止める）
preventZoom();
document.addEventListener('contextmenu', event => {
    if (!event.target.closest('input, textarea')) event.preventDefault();
});

// ===== 起動 =====

async function boot() {
    // 動きの速さ：演出の長さに倍率を掛け、「なし」なら動かさない
    const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
    applyScale();
    Motion.onSpeedChange(applyScale);
    showTitle();
    fetchSharedDecks().then(() => { if (scene === 'title') renderDeckSelect(); }, () => {});
    // 招待のURL（?room=部屋番号）か前回入っていた部屋があれば、その部屋に入る（共通の NetplayLobby）
    await online.boot();
}

boot();

// ホーム画面に置いて、オフラインでも開けるようにする（PWA。pwa.mjs）
registerServiceWorker();

// 確認用：画面の外からゲームを触れるようにする
window.__app = { get scene() { return scene; }, online, screen, startCpuGame };
