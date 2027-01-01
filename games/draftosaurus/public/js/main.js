/**
 * 画面の進行：タイトル → ゲーム → 結果
 * ゲームの状態はコントローラーのビューだけを見て描く（オンライン対戦のコントローラーに差し替えられるように）
 */

import { say, follow, followEvents, resetAnnounce } from './announce.js';
import LocalGameController, { CPU_STEP_DELAY_MS } from './game-controller.js';
import Game, { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { createSaveSlot, notifyBrokenSave, saveStartSettings, loadStartSettings, guardStart } from './safe-storage.js';
import { SPECIES, ZONES, DIE_FACES } from './dinos.js';
import { dieAllows, countSpecies, blockedReason } from './park.js';
import { spritesMarkup, dinoSvg, faceSvg } from './art.js';
import { boardHtml } from './board.js';
import { createSeed } from './random.js';
import { normalizeLevel } from './cpu-player.js';
import { helpMarkup } from './help.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'draftosaurus';
const $ = id => document.getElementById(id);
const KEYS = { settings: 'draftosaurus.settings.v1', save: 'draftosaurus.save.v1' };
const START_KEY = `${KEYS.settings}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const RESULT_DELAY_MS = 1100;
// 公開の見せ場：各人の欄に置いた恐竜を大きく出し、次のダイスと手札はそのあとで動かす（この間は操作も止める）
const SHOW_MS = 900;
const PLACE_GUARD_MS = 450; // 二度押しで、下見を見ないまま置かないように待つ
// 動き（普通の速さでの長さ。CSS の動きと合わせる）
const ROLL_MS = 550;      // サイコロ
const DROP_MS = 500;      // 置いた恐竜
const DEAL_MS = 900;      // 手札のトークンが入ってくる
// 確かめるときだけ、URL の ?cpuDelay=ミリ秒 で CPU の間隔を縮められる
const CPU_DELAY = Number(new URLSearchParams(location.search).get('cpuDelay')) || undefined;

const store = {
    load(key) {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    save(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できなくても遊べる */ }
    },
    remove(key) {
        try { localStorage.removeItem(key); } catch { /* 同上 */ }
    }
};

// 「続きから」の保存。保存するのはコントローラーの saveData()。再生できない保存は load() がよける
const saveSlot = createSaveSlot(KEYS.save, {
    replay: saved => Game.replay(saved.players, saved.options, saved.commands),
    isOver: local => local.game.isOver(),
    persist: local => local.saveData()
});

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 動きの速さを、CSS（--motion-scale・data-motion）に伝える
const paintMotion = () => {
    document.documentElement.style.setProperty('--motion-scale', Motion.speedScale());
    document.documentElement.dataset.motion = Motion.enabled() ? 'normal' : 'off';
};
paintMotion();
Motion.onSpeedChange(paintMotion);

let settings = { count: 4, level: 'normal', ...store.load(KEYS.settings) };
settings.level = normalizeLevel(settings.level);
let scene = 'title';
let controller = null;
let view = null;
let seenSeq = 0;
let ui = { dino: null, zone: null, key: null };
// 演出：さっき置いた場所、各人が最後に置いたもの、手が来た向き
let fx = { just: null, handFrom: null, roll: false };
let lastPlaced = {};
let show = null; // 公開の見せ場の間だけ { placements, handFrom, roll, toast, sound, timer }
let cancelResult = null;

const nameOf = seat => (seat === view.seat ? (currentUser() || 'あなた') : view.players[seat].name);

// ---------- 画面の切り替え ----------

function showScene(name) {
    scene = name;
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
    if (name === 'title') renderTitle();
}

function renderTitle() {
    document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === settings.count)));
    document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === settings.level)));
    $('resume').hidden = !saveSlot.peek();
    $('start').className = $('resume').hidden ? 'primary' : 'secondary'; // 途中の対局があるときは「続きから」が主
    $('online-button').hidden = !online.available;
}

// タイトルの絵：川をはさんだ公園と、6 種の恐竜
function drawTitleArt() {
    const dinos = ['brachio', 'trex', 'stego', 'tri', 'para', 'spino'];
    const pos = [[14, 30, 62], [76, 52, 50], [140, 60, 46], [196, 40, 56], [40, 74, 40], [176, 78, 42]];
    const art = dinos.map((d, i) => {
        const [x, y, w] = pos[i];
        return `<use href="#dino-${d}" x="${x}" y="${y}" width="${w}" height="${w * 0.75}"/>`;
    }).join('');
    $('title-art').innerHTML = `
        <rect x="2" y="20" width="256" height="96" rx="18" fill="#3f7d45" stroke="#1d3d22" stroke-width="2"/>
        <path d="M2 82h256v16c0 10-8 18-18 18H20c-10 0-18-8-18-18Z" fill="#9cbf55"/>
        <path d="M118 20c10 20-12 40 4 60s-6 26 0 36h22c-6-12 14-18 0-36s6-40-4-60Z" fill="#4c9fd4"/>
        <path d="M124 36c4 3 8 3 12 0M122 62c4 3 8 3 12 0M128 92c4 3 8 3 12 0" fill="none" stroke="#c9e7f7" stroke-width="2" stroke-linecap="round"/>
        <g fill="#2a5f30"><circle cx="30" cy="28" r="12"/><circle cx="46" cy="22" r="10"/><circle cx="222" cy="26" r="12"/><circle cx="238" cy="34" r="9"/></g>
        ${art}`;
}

// ---------- ゲームの開始 ----------

// 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
function playAgain() {
    const used = loadStartSettings(START_KEY);
    const chosen = settings;
    if (used) {
        settings = { ...chosen, ...used };
        settings.level = normalizeLevel(settings.level);
    }
    try {
        startGame(newSetup());
    } finally {
        settings = chosen;
    }
}

function newSetup() {
    saveStartSettings(START_KEY, settings);
    const players = [{ name: currentUser() || 'あなた', isCPU: false }];
    for (let i = 1; i < settings.count; i++) players.push({ name: CPU_NAMES[i - 1], isCPU: true });
    return { players, options: { seed: createSeed() }, level: settings.level };
}

function startGame(setup) {
    let local;
    try {
        local = new LocalGameController({ ...setup, cpuDelay: CPU_DELAY }, { onUpdate, onError });
    } catch (error) {
        console.warn(error);
        saveSlot.clear();
        local = new LocalGameController({ ...newSetup(), cpuDelay: CPU_DELAY }, { onUpdate, onError });
    }
    beginGame(local);
}

// ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
function beginGame(next) {
    if (controller !== next) controller?.stop();
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    cancelResult?.();
    clearShow();
    resetAnnounce();
    controller = next;
    view = controller.getView();
    seenSeq = view.eventSeq;
    ui = { dino: null, zone: null, key: null };
    fx = { just: null, handFrom: null, roll: true };
    holdFx();
    lastPlaced = lastPlacementsOf(view.events);
    showScene('game');
    render();
    if (view.phase === 'end') showResult();
    saveProgress();
}

// 続きから開いたときも、各人が最後に置いたものを出す
function lastPlacementsOf(events) {
    const reveal = [...events].reverse().find(e => e.type === 'reveal');
    return reveal ? Object.fromEntries(reveal.placements.map(p => [p.seat, p])) : {};
}

// オンライン対戦は保存しない（部屋の記録はサーバーにある）
function saveProgress() {
    if (!controller || controller.isOnline) return;
    saveSlot.save(controller);
}

function goHome() {
    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    if (controller?.isOnline) return online.confirmLeave();
    controller?.stop();
    controller = null;
    cancelResult?.();
    clearShow();
    showScene('title');
}

// ---------- オンライン対戦（入口とロビーは netplay-lobby.js の画面） ----------

const online = new NetplayLobby({
    title: 'ドラフトザウルス',
    game: 'draftosaurus',
    serverUrl: getServerUrl(),
    cpuStepDelayMs: CPU_STEP_DELAY_MS,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }],
    onStart: (next) => beginGame(next),
    onUpdate: () => onUpdate(),
    onError: (message) => onError(message),
    onExit: () => {
        controller = null;
        cancelResult?.();
        clearShow();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        showScene('title');
    }
});

// ---------- 更新 ----------

// 描き直しで始まる CSS の動きが終わるまで、CPU を待たせる
function holdFx() {
    if (fx.just) Motion.hold(DROP_MS);
    if (fx.roll) Motion.hold(ROLL_MS);
    if (fx.handFrom) Motion.hold(DEAL_MS);
}

function onUpdate() {
    if (!controller) return;
    view = controller.getView();
    // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
    if (view.phase === 'end') recordLocalResult();
    const fresh = view.events.filter(e => e.seq > seenSeq);
    seenSeq = view.eventSeq;
    fx = { just: null, handFrom: null, roll: false };
    const reveal = [...fresh].reverse().find(e => e.type === 'reveal');
    if (reveal) {
        lastPlaced = Object.fromEntries(reveal.placements.map(p => [p.seat, p]));
        fx.just = { zone: lastPlaced[view.seat].zone };
    }
    // 次の手番の動き（手札・ダイス・ラウンドの知らせ）
    const next = { handFrom: null, roll: fresh.some(e => e.type === 'roll'), toast: null };
    const newRound = fresh.some(e => e.type === 'round' && e.round > 1);
    const pass = fresh.find(e => e.type === 'pass');
    if (pass && view.phase !== 'end' && !newRound) next.handFrom = pass.direction === 'left' ? 'right' : 'left';
    if (newRound) {
        next.handFrom = 'top';
        next.toast = view.discardRule ? `第${view.round}ラウンド` : `第${view.round}ラウンド：手札は${nameOf(passToSeat())}へ渡す`;
    }
    if (reveal) startShow(reveal, { ...next, sound: newRound ? 'draw' : next.roll ? 'dice' : null });
    else if (show) {
        // 見せ場の途中に届いた更新：次の動きは、見せ場の終わりにまとめる
        show.handFrom = next.handFrom ?? show.handFrom;
        show.roll ||= next.roll;
        show.toast = next.toast ?? show.toast;
    } else {
        fx.handFrom = next.handFrom;
        fx.roll = next.roll;
        if (next.toast) showToast(next.toast);
    }
    holdFx();
    if (fresh.some(e => e.type === 'end')) {
        cancelResult?.();
        cancelResult = Motion.afterIdle(showResult, RESULT_DELAY_MS);
    }
    playSounds(fresh);
    saveProgress();
    render();
}

// 読み上げる文（ほかの人が置いた場所。自分の分は読まない）
function eventLine(e) {
    if (e.type === 'discarded') return 'みんなが恐竜を箱に戻しました';
    if (e.type !== 'reveal') return '';
    return e.placements.filter(p => p.seat !== view.seat).map(p => `${nameOf(p.seat)}は${SPECIES[p.dino].short}を${ZONES[p.zone].name}へ`).join('、');
}

// 公開の見せ場を始める（続けて公開が届いたら、新しいほうに入れ替える）
function startShow(reveal, next) {
    clearShow();
    show = { ...next, placements: Object.fromEntries(reveal.placements.map(p => [p.seat, p])) };
    show.timer = setTimeout(endShow, SHOW_MS);
    // CPU は、見せ場と次の手札が動き終わるまで待つ
    if (view.phase !== 'end') Motion.hold(SHOW_MS + (show.handFrom || show.roll ? DEAL_MS : 0));
}

function endShow() {
    const { handFrom, roll, toast, sound } = show;
    show = null;
    fx = { just: null, handFrom, roll };
    holdFx();
    if (toast) showToast(toast);
    if (sound) music.play(sound);
    render();
}

function clearShow() {
    clearTimeout(show?.timer);
    show = null;
}

// 効果音：1回の更新に1つだけ鳴らす（公開のあとのダイスと次のラウンドの音は、見せ場の終わりに鳴らす）。終局は1位なら勝ち（同点は知らせ）・それ以外は負け、
// 自分が選び終えたら置く音、新しいラウンドは引く音、ダイスを振ったらさいころの音、公開は知らせ（ほかの人が選び終えたのは鳴らさない）
function playSounds(fresh) {
    const end = fresh.find(e => e.type === 'end');
    if (end) {
        const firsts = end.ranking.filter(r => r.rank === 1);
        if (!firsts.some(r => r.seat === view.seat)) return music.play('lose');
        return music.play(firsts.length > 1 ? 'notify' : 'win');
    }
    if (fresh.some(e => e.type === 'chosen' && e.seat === view.seat)) return music.play('place');
    if (fresh.some(e => e.type === 'reveal')) return music.play('notify');
    if (fresh.some(e => e.type === 'round' && e.round > 1)) return music.play('draw');
    if (fresh.some(e => e.type === 'roll')) return music.play('dice');
    if (fresh.some(e => e.type === 'discarded')) music.play('notify');
}

function onError(message) {
    music.play('error');
    say(message);
    const prompt = $('action').querySelector('.prompt');
    if (prompt) prompt.textContent = message;
}

// 公開の見せ場の間は、選べない
const choosing = () => !show && !!view?.handOptions;
const discarding = () => !show && !!view?.discarding;
// 渡す向きの短い表示（2 人のときは交換）。矢印だけでは誰に渡すのか分からないので、渡す相手の名前を書く
const passToSeat = () => view.direction === 'left' ? (view.seat + 1) % view.players.length : (view.seat + view.players.length - 1) % view.players.length;
const passText = () => (view.discardRule ? '⇄交換' : `手札は${escapeHtml(nameOf(passToSeat()))}へ渡す`);
const optionOf = dino => view.handOptions?.find(o => o.dino === dino) ?? null;

// ---------- 操作 ----------

// index は手の中の位置。同じ種類の別の駒を押したときは、選び直す（外すのは、同じ駒を押したときだけ）
function selectDino(dino, index = null) {
    if (!(choosing() || discarding())) return;
    const at = index ?? (view.hand ?? []).indexOf(dino);
    if (ui.dino === dino && at !== selectedIndex()) {
        ui.index = at;
        music.play('select');
        render();
        return;
    }
    ui.dino = ui.dino === dino ? null : dino;
    ui.index = at;
    music.play(ui.dino ? 'select' : 'cancel');
    ui.zone = null;
    render();
}

// 選んだ印を付ける駒の位置
function selectedIndex() {
    const hand = view.hand ?? [];
    if (!ui.dino) return -1;
    return hand[ui.index] === ui.dino ? ui.index : hand.indexOf(ui.dino);
}

function selectZone(zone, event) {
    if (!choosing()) return;
    if (!ui.dino) return showToast('先に下の恐竜を選んでください');
    const option = optionOf(ui.dino);
    if (!option?.zones.some(z => z.zone === zone)) {
        const reason = blockedReason(view.players[view.seat].park, ui.dino, view.die, view.exempt, zone);
        if (reason) showToast(reason);
        return;
    }
    // 同じ場所をもう一度押したら置く。指やマウスの二度押しは数えない（キーボードの操作は detail が 0）
    if (ui.zone === zone) {
        if (event?.detail > 0 && performance.now() < ui.zoneGuard) return;
        place();
        return;
    }
    music.play('select');
    ui.zone = zone;
    ui.zoneGuard = performance.now() + PLACE_GUARD_MS;
    render();
}

function place() {
    if (!ui.dino || !ui.zone) return;
    const command = { type: 'place', dino: ui.dino, zone: ui.zone };
    ui.dino = null;
    ui.zone = null;
    controller.send(command);
}

// 2 人のとき：選んだ恐竜を箱に戻す
function discard() {
    if (!discarding() || !ui.dino) return;
    const command = { type: 'discard', dino: ui.dino };
    ui.dino = null;
    controller.send(command);
}

// ヒント：おすすめの恐竜と場所を選んだ状態にし、決めるボタンに印を付ける
function showHint() {
    if (!controller || !view || show) return;
    const command = controller.hint();
    if (!command) return showToast('選ぶ番になったら、おすすめを出せます');
    ui.dino = command.dino;
    ui.zone = command.type === 'place' ? command.zone : null;
    ui.zoneGuard = 0;
    ui.index = null;
    ui.hint = `${ui.dino}:${ui.zone}`;
    render();
    showToast(command.type === 'place' ? `おすすめ：${SPECIES[command.dino].short}を${ZONES[command.zone].name}へ` : `おすすめ：${SPECIES[command.dino].short}を箱に戻す`);
}

// できることが 1 つだけなら選んでおく（最後の 1 匹）
function autoSelect() {
    if (!choosing() || ui.dino) return;
    const kinds = view.handOptions;
    if (kinds.length === 1) ui.dino = kinds[0].dino;
}

// ---------- 描画 ----------

function render() {
    if (!view) return;
    $('hint').hidden = Boolean(controller?.isOnline); // ヒントはローカル対戦だけ
    const key = `${view.round}:${view.turn}:${view.phase}`;
    if (ui.key !== key) ui = { dino: null, zone: null, key };
    autoSelect();
    renderTop();
    renderRivals();
    renderBoard();
    renderAction();
    markHint();
    renderHand();
    followEvents(view.events, eventLine);
    // 公開の見せ場の間は、番を読まない
    const turnText = choosing() ? `あなたの番です。${view.exempt ? '自由に置ける' : DIE_FACES[view.die].text}` : discarding() ? '箱に戻す恐竜を選ぶ番です' : '';
    follow('turn', turnText, `${view.round}:${view.turn}:${view.phase}`);
    // 演出は 1 回だけ（恐竜を選び直したときの描き直しで、くり返さない）
    fx = { just: null, handFrom: null, roll: false };
}

function renderTop() {
    $('turn-info').innerHTML = view.phase === 'end' ? '<b>ゲーム終了</b>'
        : `<b>第${view.round}ラウンド</b><span class="turn-line"><span class="turn-count">${view.turn}/${view.turns}</span><span class="dir">${passText()}</span></span>`;
    const die = $('die');
    $('turn-info').classList.toggle('wide', view.phase === 'end');
    if (view.phase === 'end') {
        die.innerHTML = '';
        die.hidden = true;
        return;
    }
    die.hidden = false;
    die.classList.remove('waiting-show');
    // 2 人のときの箱に戻す段階：ダイスは関係ないので薄くし、何をする番かを出す
    if (view.phase === 'discard') {
        die.className = 'die-badge discard';
        die.innerHTML = `<span class="die-face">${faceSvg(view.die, 'die-icon')}</span>
            <span class="die-text"><b>箱に戻す番</b><small>残りは相手と交換</small></span>`;
        return;
    }
    const face = DIE_FACES[view.die];
    const who = view.exempt ? 'あなたが振った' : `${escapeHtml(nameOf(view.roller))}が振った`;
    die.className = `die-badge${view.exempt ? ' exempt' : ''}${fx.roll ? ' rolling' : ''}${show?.roll ? ' waiting-show' : ''}`;
    die.innerHTML = `<span class="die-face">${faceSvg(view.die, 'die-icon')}</span>
        <span class="die-text"><b>${view.exempt ? '自由に置ける' : face.text}</b><small>${who}</small></span>`;
}

// 全員の欄：自分、そのあと渡す向きの順。最後に置いたものと、選び終えた印
// 手の恐竜を選んでいる間は、最後に置いたものの代わりに、各人が持つその種類の数を出す（王の座の判断に使う）
// 公開の直後は、置いた恐竜を大きく重ねる
function renderRivals() {
    const n = view.players.length;
    const order = view.players.map((_, i) => (view.seat + i) % n);
    const passTo = view.direction === 'left' ? (view.seat + 1) % n : (view.seat + n - 1) % n;
    const counting = ui.dino && (choosing() || discarding()) ? ui.dino : null;
    $('rivals').innerHTML = order.map(seat => {
        const p = view.players[seat];
        const last = lastPlaced[seat];
        const status = view.phase !== 'choose' && view.phase !== 'discard' ? '' : p.ready ? '<span class="ready" title="選び終えた">✓</span>' : '<span class="thinking" title="選んでいる">…</span>';
        let lastHtml = last ? `<span class="last">${dinoSvg(last.dino, 'dino mini')}<span>${ZONES[last.zone].short}</span></span>` : '<span class="last muted">—</span>';
        if (counting) lastHtml = `<span class="last species-count" aria-label="${SPECIES[counting].short}の数">${dinoSvg(counting, 'dino mini')}<span>×${countSpecies(p.park, counting)}</span></span>`;
        const placed = show?.placements[seat];
        const showHtml = placed ? `<span class="rv-show">${dinoSvg(placed.dino)}<small>${ZONES[placed.zone].short}</small></span>` : '';
        const tags = [seat === view.roller && view.phase === 'choose' ? `<span class="tag-die" title="ダイスを振った">${faceSvg(view.die, 'tag-icon')}</span>` : '',
            seat === passTo && seat !== view.seat && view.phase !== 'end' && !view.discardRule ? `<span class="tag-pass" title="手を渡す相手">渡す相手</span>` : ''].join('');
        return `<button class="rival${seat === view.seat ? ' me' : ''}" data-seat="${seat}">
            <span class="rv-head"><span class="rv-name">${escapeHtml(nameOf(seat))}</span><span class="rv-score">${p.score.total}</span>${status}</span>
            <span class="rv-foot">${lastHtml}${tags}</span>${showHtml}
        </button>`;
    }).join('');
}

function renderBoard() {
    const me = view.players[view.seat];
    const option = ui.dino ? optionOf(ui.dino) : null;
    const legal = option ? new Map(option.zones.map(z => [z.zone, z.gain])) : null;
    // 恐竜を選ぶ前は、ダイスの決まりで置ける囲いをうっすら示す
    const dieZones = choosing() && !view.exempt ? new Set(Object.keys(ZONES).filter(k => k !== 'river' && dieAllows(me.park, k, view.die))) : null;
    $('board').innerHTML = boardHtml(me, {
        interactive: true, legal, dieZones,
        preview: ui.zone ? { zone: ui.zone, dino: ui.dino } : null,
        just: fx.just
    });
}

function renderAction() {
    const el = $('action-main');
    if (view.phase === 'end') {
        el.innerHTML = '<div class="prompt">ゲーム終了</div><button class="primary" data-act="result">結果</button>';
        return;
    }
    if (show) {
        el.innerHTML = '<div class="prompt">みんなが置きました</div><button class="primary" disabled>置く</button>';
        return;
    }
    if (discarding()) {
        const text = ui.dino ? `${SPECIES[ui.dino].short}を箱に戻す` : '箱に戻す恐竜を選ぶ（残りは相手と交換）';
        el.innerHTML = `<div class="prompt">${text}</div><button class="primary" data-act="discard" ${ui.dino ? '' : 'disabled'}>戻す</button>`;
        return;
    }
    if (!choosing()) {
        const waiting = view.players.filter(p => !p.ready && p.id !== view.seat).map(p => escapeHtml(p.name));
        const c = view.myChoice;
        const mine = !c ? '' : c.type === 'discard' ? `${SPECIES[c.dino].short}を箱へ。` : `${SPECIES[c.dino].short}を${ZONES[c.zone].name}へ。`;
        const label = view.phase === 'discard' ? '戻す' : '置く';
        el.innerHTML = `<div class="prompt">${mine}${waiting.length ? `${waiting.join('・')}を待っています` : ''}</div><button class="primary" disabled>${label}</button>`;
        return;
    }
    let text;
    if (!ui.dino) text = '置く恐竜を選ぶ';
    else if (!ui.zone) text = `${SPECIES[ui.dino].short}を置く場所を選ぶ`;
    else {
        const gain = optionOf(ui.dino).zones.find(z => z.zone === ui.zone).gain;
        text = `${ZONES[ui.zone].name}へ<span class="gain-inline${gain < 0 ? ' minus' : ''}">${gain > 0 ? '+' : ''}${gain}点</span>`;
    }
    el.innerHTML = `<div class="prompt">${text}</div><button class="primary" data-act="place" ${ui.zone ? '' : 'disabled'}>置く</button>`;
}

// ヒントの手を選んでいる間は、決めるボタンに印を付ける（描き直しても消さない）
function markHint() {
    const button = $('action').querySelector('[data-act]');
    if (button && ui.hint && ui.hint === `${ui.dino}:${ui.zone}`) button.classList.add('recommended');
}

function renderHand() {
    const hand = view.hand ?? [];
    const can = choosing() || discarding();
    $('hand').classList.toggle('waiting-show', Boolean(show?.handFrom));
    // 同じ種類が複数あるときは、押した 1 匹を選んだ印にする
    const marked = selectedIndex();
    const from = fx.handFrom;
    $('hand').innerHTML = hand.map((d, i) => {
        const chosen = view.myChoice && i === hand.indexOf(view.myChoice.dino);
        const cls = ['token', i === marked ? 'selected' : '', chosen ? 'chosen' : '', can ? '' : 'idle', from ? `in-${from}` : ''].filter(Boolean).join(' ');
        return `<button class="${cls}" data-dino="${d}" style="--i:${i}" aria-label="${SPECIES[d].name}">${dinoSvg(d)}</button>`;
    }).join('');
}

// ---------- 知らせ ----------

let toastTimer = null;
function showToast(text) {
    say(text);
    let el = document.querySelector('.toast');
    if (!el) {
        el = document.createElement('div');
        el.className = 'toast';
        $('screen-game').append(el);
    }
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth;
    // おすすめの囲いを隠さないように、公園のすぐ上に出す（CSS が中央合わせなので、高さの半分を足す）。公園が見えない画面では、CSS の場所のまま
    const board = $('board').getBoundingClientRect();
    const screen = $('screen-game').getBoundingClientRect();
    el.style.top = board.height ? `${Math.max(8, board.top - screen.top - el.offsetHeight - 4) + el.offsetHeight / 2}px` : '';
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

// ---------- ダイアログ ----------

function openDialog(id) {
    const dialog = $(id);
    if (dialog.open) return;
    controller?.pause();
    dialog.showModal();
}

function setupDialogs() {
    document.querySelectorAll('dialog').forEach(dialog => {
        dialog.addEventListener('click', e => {
            if (e.target === dialog || e.target.closest('[data-close]')) dialog.close();
        });
        dialog.addEventListener('close', () => {
            if (![...document.querySelectorAll('dialog')].some(d => d.open)) controller?.resume();
        });
    });
    $('help-content').innerHTML = helpMarkup();
}

const BREAKDOWN = [['forest', '森'], ['meadow', '草原'], ['love', '恋人'], ['trio', '木'], ['king', '王'], ['island', '島'], ['river', '川'], ['trex', 'ティラノ']];

function openPark(seat) {
    if (!view) return;
    const p = view.players[seat];
    $('park-title').textContent = seat === view.seat ? 'あなたの公園' : `${p.name}の公園`;
    const counts = Object.keys(SPECIES).map(s => {
        const k = Object.values(p.park).flat().filter(d => d === s).length;
        return k ? `<span class="count">${dinoSvg(s, 'dino mini')}${k}</span>` : '';
    }).join('');
    $('park-body').innerHTML = `
        <div class="park-stats"><b>${p.score.total}点</b><span class="muted">今の点</span>${counts}</div>
        <div class="board static">${boardHtml(p, { last: lastPlaced[seat] })}</div>
        <div class="breakdown">${BREAKDOWN.map(([k, l]) => `<span>${l} <b>${p.score[k]}</b></span>`).join('')}</div>`;
    openDialog('park-dialog');
}

// ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
// id はシードから作る（同じ対戦を2回数えない）
let recordedId = null;
function recordLocalResult() {
    if (!controller || controller.isOnline || !view?.scores) return;
    if (view.players.filter(player => !player.isCPU).length !== 1) return;
    const id = `${GAME}-${controller.game.options.seed}`;
    if (recordedId === id) return;
    recordedId = id;
    const winners = view.ranking.filter(r => r.rank === 1).map(r => r.seat);
    recordResult({ game: GAME, id, outcome: outcomeFromWinners(winners, view.seat, view.players.length) });
}

function showResult() {
    if (!view?.scores || scene !== 'game') return;
    recordLocalResult();
    const winners = view.ranking.filter(r => r.rank === 1).map(r => r.seat);
    $('result-title').textContent = winners.length > 1 && winners.length === view.players.length ? '引き分け' : winners.includes(view.seat) ? (winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${winners.map(nameOf).join('と')}の勝ち`;
    // 合計は名前のすぐ右に（狭い画面で、右へはみ出して隠れないように）
    $('result-head').innerHTML = `<th></th><th>合計</th>${BREAKDOWN.map(([, l]) => `<th>${l}</th>`).join('')}`;
    $('result-body').innerHTML = view.ranking.map(r => {
        const s = view.scores[r.seat];
        // 点が並んだ人には、決め手になるティラノサウルスの頭数を添える
        const rex = view.ranking.some(o => o.seat !== r.seat && o.total === r.total) ? `<small>（ティラノ${r.trex ?? countSpecies(view.players[r.seat].park, 'trex')}頭）</small>` : '';
        return `<tr class="${r.seat === view.seat ? 'me' : ''}"><th>${r.rank}. ${escapeHtml(nameOf(r.seat))}${rex}</th><td class="total">${s.total}</td>${BREAKDOWN.map(([k]) => `<td>${s[k]}</td>`).join('')}</tr>`;
    }).join('');
    const tied = view.ranking.some((r, i) => i > 0 && r.total === view.ranking[i - 1].total);
    $('result-note').textContent = tied ? '同点は、ティラノサウルスの少ない方が上。頭数も同じなら同じ順位' : '';
    openDialog('result-dialog');
}

// ---------- 準備 ----------

function setup() {
    $('sprites').innerHTML = spritesMarkup();
    drawTitleArt();
    setupDialogs();
    const segment = (id, apply) => $(id).addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        apply(b.dataset);
        store.save(KEYS.settings, settings);
        renderTitle();
    });
    segment('player-count', d => { settings.count = Number(d.count); });
    segment('cpu-level', d => { settings.level = d.level; });
    guardStart($('start'), saveSlot.peek, () => startGame(newSetup()));
    $('online-button').addEventListener('click', () => online.open());
    $('resume').addEventListener('click', () => {
        const saved = saveSlot.load();
        if (saved) return startGame(saved);
        notifyBrokenSave();
        renderTitle();
    });
    $('open-help-title').addEventListener('click', () => openDialog('help-dialog'));
    $('open-help').addEventListener('click', () => openDialog('help-dialog'));
    $('hint').addEventListener('click', showHint);
    $('home').addEventListener('click', goHome);
    $('rivals').addEventListener('click', e => {
        const b = e.target.closest('[data-seat]');
        if (b) openPark(Number(b.dataset.seat));
    });
    $('board').addEventListener('click', e => {
        const z = e.target.closest('[data-zone]');
        if (z) selectZone(z.dataset.zone, e);
    });
    $('hand').addEventListener('click', e => {
        const b = e.target.closest('[data-dino]');
        if (b) selectDino(b.dataset.dino, [...$('hand').children].indexOf(b));
    });
    $('action').addEventListener('click', e => {
        const act = e.target.closest('[data-act]');
        if (!act) return;
        if (act.dataset.act === 'result') showResult();
        else if (act.dataset.act === 'discard') discard();
        else place();
    });
    $('again').addEventListener('click', () => {
        $('result-dialog').close();
        if (controller?.isOnline) return online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        playAgain();
    });
    $('result-home').addEventListener('click', () => {
        $('result-dialog').close();
        if (controller?.isOnline) return online.leave();
        goHome();
    });

    // ページの拡大を止める
    preventZoom();
    document.addEventListener('contextmenu', e => {
        if (!e.target.closest('input, textarea')) e.preventDefault();
    });

    showScene('title');
    registerServiceWorker();
    // 確かめるときに使う
    window.__app = { get controller() { return controller; }, get view() { return view; }, get ui() { return ui; }, startGame, selectDino, selectZone, place, discard, openPark, showResult, online };
    // 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
    online.boot();
}

setup();
