/**
 * 画面の進行：タイトル → ゲーム → 結果
 * ゲームの状態はコントローラーのビューだけを見て描く（オンライン対戦のコントローラーに差し替えられるように）
 */

import { say, follow, followEvents, resetAnnounce } from './announce.js';
import LocalGameController from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { cardOf, keyOf, FACES, FACE_NAMES, MONSTERS } from './cards.js';
import { monsterSvg, monsterOf, dieSvg, icon, describeEvent, reasonText } from './art.js';
import { createSeed } from './random.js';
import { helpMarkup } from './help.js';
import { music } from './music.js';
import Game, { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { createSaveSlot, notifyBrokenSave, saveStartSettings, loadStartSettings, guardStart } from './safe-storage.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const $ = id => document.getElementById(id);
const KEYS = { settings: 'kingoftokyo.settings.v1', save: 'kingoftokyo.save.v1' };
const START_KEY = `${KEYS.settings}.start`;
// 動き（普通の速さでの長さ。部品が速さの設定を掛ける）
const FLY_MS = 420;     // カード・怪獣が飛ぶ
const DICE_MS = 380;    // ダイスが転がる
const POP_STAGGER = 90; // 何枚も現れるときの間
const BUY_GUARD_MS = 450; // 「決定」の二度押しで、同じ所に出る「終える」「流す」を押さないように待つ
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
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

let settings = { count: 4, level: 'normal', ...store.load(KEYS.settings) };
settings.level = normalizeLevel(settings.level);
let scene = 'title';
let controller = null;
let view = null;
let ui = freshUi();
let resultShown = false;
let lastSeq = 0;       // 音を鳴らし終えた出来事の番号
let sending = null;    // 自分が送っている操作（その間の更新は、自分の操作の結果として鳴らす）
const REROLL_GUARD_MS = 400;
let rerollGuardUntil = 0;
let buyGuardUntil = 0; // これより前に押した「終える」「流す」は受け付けない（performance.now の時刻）
let memo = freshMemo(); // 出来事の控え（受けた攻撃と、退場した理由。オンラインは出来事が差分で届くので、ここに持つ）

// 自分の操作の効果音（サイコロ・攻撃・得点は、出来事から決める）
const COMMAND_SOUNDS = { buy: 'pay', buyTop: 'pay', buyFrom: 'pay', sweep: 'pay', change: 'select', rapidHeal: 'gain' };

// ヒント：おすすめの手 { key, command }（その場面の間だけ）
let hint = null;
const HINT_BUTTON = '<button type="button" id="hint" class="chip hint-button" data-act="hint" aria-label="ヒント" title="おすすめの手"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></svg>ヒント</button>';
const hintKey = () => `${view.turnNo}:${view.decision?.kind}:${view.events.at(-1)?.seq ?? 0}`;

// おすすめの手を、選んだ状態にして光らせる（残すダイス・買うカード・ダイアログの答え）
function showHint() {
    if (!mine() || !controller || controller.isOnline) return;
    const c = controller.suggest();
    if (!c) return;
    music.play('select');
    hint = { key: hintKey(), command: c };
    if (c.type === 'healingRay') ui.ray = { ...c.give };
    if (c.type === 'reroll') ui.kept = new Set(view.dice.map((_, i) => i).filter(i => !c.dice.includes(i)));
    if (c.type === 'buy') ui.card = c.card;
    if (c.type === 'resolve' || c.type === 'endBuy' || c.type === 'sweep') ui.card = null;
    render();
}

function renderHint() {
    const c = hint?.key === hintKey() && mine() ? hint.command : null;
    if (!c) {
        hint = null;
        return;
    }
    const d = view.decision;
    const target = {
        reroll: '#actions [data-act="reroll"]', resolve: '#actions [data-act="resolve"]', change: `#actions [data-change="${c.card}"]`,
        buy: '#actions [data-act="buy"]', sweep: '#actions [data-act="sweep"]', endBuy: '#actions [data-act="endBuy"]',
        buyTop: '#actions [data-act="otherBuys"]', buyFrom: '#actions [data-act="otherBuys"]',
        yield: `[data-answer="${c.yes ? 'yield' : 'stay'}"]`, wings: `[data-answer="${c.yes ? 'yes' : 'no'}"]`,
        probe: c.index === null || c.index === undefined ? '[data-answer="noProbe"]' : `[data-probe="${c.index}"]`,
        opportunist: c.card ? `#decide-body .pick[data-card="${c.card}"]` : '[data-answer="noBuy"]',
        mimic: c.target ? `[data-mimic="${d.targets.findIndex(t => t.seat === c.target.seat && t.card === c.target.card)}"]` : '[data-answer="noMimic"]',
        metamorph: '[data-answer="metamorph"]', healingRay: '[data-answer="ray"]'
    }[c.type];
    if (target) document.querySelector(target)?.classList.add('suggested');
    if (c.type === 'buy') $('market').querySelector(`[data-card="${c.card}"]`)?.classList.add('suggested');
}

function freshUi() {
    return { key: null, kept: new Set(), card: null, change: null, ray: {} };
}

function freshMemo() {
    return { owner: null, attacker: null, hits: [], last: null, ko: null };
}

// 新しい出来事から、自分の前の番よりあとに失った体力と、退場した理由を控える
function noteEvents(events) {
    const me = view.seat;
    events.forEach(e => {
        if (e.type === 'turn') {
            if (memo.owner === me && e.seat !== me) memo.hits = [];
            memo.owner = e.seat;
        } else if (e.type === 'attack') {
            memo.attacker = e.seat;
        } else if (e.seat !== me) {
            return;
        } else if (e.type === 'damage') {
            memo.last = e.reason === 'attack' && memo.attacker !== null ? `${nameOf(memo.attacker)}の攻撃` : reasonText(e.reason);
            if (memo.owner !== me) memo.hits.push(`${memo.last} −${e.n}`);
        } else if (e.type === 'knockOut') {
            memo.ko = memo.last;
        } else if (e.type === 'reborn') {
            memo.ko = null;
        }
    });
}

const nameOf = seat => (seat === view.seat ? (currentUser() || 'あなた') : view.players[seat].name);
const mine = kind => view?.decision && view.decision.seat === view.seat && (!kind || view.decision.kind === kind);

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

function drawTitleArt() {
    const skyline = '<svg class="skyline" viewBox="0 0 232 70" aria-hidden="true"><path d="M0 70V40h20V25h18v20h14V10h22v35h12V30h20v40h10V20h16v25h14V35h18v35h10V15h24v30h14V28h20v42z" fill="#2a2466"/><g fill="#f7dc6f" opacity=".7"><rect x="58" y="16" width="4" height="5"/><rect x="66" y="26" width="4" height="5"/><rect x="152" y="30" width="4" height="5"/><rect x="236" y="22" width="4" height="5"/><rect x="246" y="34" width="4" height="5"/></g></svg>';
    $('title-art').innerHTML = `<div class="title-monsters">${MONSTERS.map(m => monsterSvg(m.key, 52)).join('')}</div>${skyline}`;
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
    resultShown = false;
    hint = null;
    resetAnnounce();
    controller = next;
    view = controller.getView();
    lastSeq = view.events.at(-1)?.seq ?? 0;
    ui = freshUi();
    buyGuardUntil = 0;
    memo = freshMemo();
    noteEvents(view.events);
    showScene('game');
    render();
    checkEnd();
    saveProgress();
}

function saveProgress() {
    if (!controller || controller.isOnline) return; // オンライン対戦はサーバーが持つ
    saveSlot.save(controller);
}

function goHome() {
    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    if (controller?.isOnline) return online.confirmLeave();
    controller?.stop();
    controller = null;
    showScene('title');
}

// ヒントはローカル対戦だけ
const hintButton = () => (controller?.isOnline ? '' : HINT_BUTTON);

// ---------- オンライン対戦（入口とロビーは netplay-lobby.js の画面） ----------

const online = new NetplayLobby({
    title: 'キング・オブ・トーキョー',
    game: 'king-of-tokyo',
    serverUrl: getServerUrl(),
    cpuStepDelayMs: 750,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }],
    onStart: (next) => beginGame(next),
    onUpdate: () => onUpdate(),
    onError: (message) => onError(message),
    onExit: () => {
        controller = null;
        view = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        showScene('title');
    }
});

// ---------- 更新 ----------

function onUpdate() {
    if (!controller) return;
    const before = view;
    // 描き直す前に、動きの出発点（場のカード・怪獣）を測る
    const rects = before && Motion.enabled() ? measure() : null;
    view = controller.getView();
    const fresh = view.events.filter(e => e.seq > lastSeq);
    lastSeq = view.events.at(-1)?.seq ?? lastSeq;
    noteEvents(fresh);
    const wasBuying = before?.decision?.kind === 'buy' && before.decision.seat === before.seat;
    if (mine('buy') && !wasBuying) buyGuardUntil = performance.now() + BUY_GUARD_MS;
    playSound(before, fresh);
    saveProgress();
    render();
    if (rects) animateUpdate(before, fresh, rects);
    checkEnd();
}

// ---------- 動き ----------

function measure() {
    const cards = new Map();
    $('market').querySelectorAll('.pcard[data-card]').forEach(el => cards.set(el.dataset.card, Motion.rectOf(el)));
    const faces = new Map();
    $('monsters').querySelectorAll('.mon[data-seat] .mon-face').forEach(el => faces.set(Number(el.closest('.mon').dataset.seat), Motion.rectOf(el)));
    return { cards, faces };
}

// ダイスが転がって現れる（変わった目だけ。番の最初は全部）
function tumble(el, delay) {
    if (!Motion.enabled() || !el) return;
    const length = Motion.ms(DICE_MS);
    const animation = el.animate([
        { transform: 'rotate(-220deg) scale(.4)', opacity: 0 },
        { transform: 'rotate(18deg) scale(1.12)', opacity: 1, offset: 0.7 },
        { transform: 'rotate(0) scale(1)', opacity: 1 }
    ], { duration: length, delay: Motion.ms(delay), easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'backwards' });
    Motion.track(animation, length + Motion.ms(delay));
}

// 前のビューから増えた出来事を動かす：買ったカードは買った怪獣へ飛び、場には新しいカードが現れる。
// 東京に入る怪獣は、その欄へ飛ぶ。ダイスは転がり、増減した数は弾む
function animateUpdate(prev, fresh, rects) {
    let settle = 0; // 飛ぶ動きが終わるまで
    fresh.forEach(e => {
        if (e.type === 'buy') {
            const from = rects.cards.get(e.card);
            const to = $('monsters').querySelector(`.mon[data-seat="${e.seat}"] .mon-face`);
            if (!from || !to) return;
            Motion.fly(from, to, { content: `<div class="pcard-fly">${cardHtml(e.card)}</div>`, size: { width: from.width, height: from.height }, duration: FLY_MS });
            settle = Math.max(settle, FLY_MS);
        } else if (e.type === 'enterTokyo') {
            const from = rects.faces.get(e.seat);
            const to = $('tokyo').querySelector(`.tz-slot[data-where="${e.where}"] svg`);
            if (!from || !to) return;
            Motion.fly(from, to, { content: monsterSvg(view.players[e.seat].monster, 46), hide: to, size: { width: 46, height: 46 }, duration: FLY_MS });
            settle = Math.max(settle, FLY_MS);
        }
    });
    // 場に増えたカード
    const fresher = [...$('market').querySelectorAll('.pcard[data-card]')].filter(el => !prev.market.includes(el.dataset.card));
    fresher.forEach((el, i) => Motion.popIn(el, { delay: (settle ? FLY_MS / 2 : 0) + i * POP_STAGGER }));
    // ダイス
    if (fresh.some(e => e.type === 'roll')) {
        const sameTurn = prev.turnNo === view.turnNo && prev.dice.length === view.dice.length;
        let n = 0;
        view.dice.forEach((face, i) => {
            if (sameTurn && prev.dice[i] === face) return;
            tumble($('dice').querySelector(`[data-die="${i}"]`), n++ * 50);
        });
    }
    // 増減した数（勝利点・体力・エネルギー）
    view.players.forEach((p, i) => {
        const old = prev.players[i];
        if (!old) return;
        [['vp', p.vp, old.vp], ['hp', p.alive ? p.health : 0, old.alive ? old.health : 0], ['energy', p.energy, old.energy]].forEach(([stat, now, was]) => {
            if (now === was) return;
            Motion.pulse($('monsters').querySelector(`.mon[data-seat="${p.id}"] [data-stat="${stat}"]`), { delay: settle, scale: 1.35 });
        });
    });
}

// 1つの更新に1つの音。自分の操作は結果の音、ほかの怪獣の手は notify、自分の番になったら turn
function playSound(before, fresh) {
    const end = fresh.find(e => e.type === 'end');
    if (end) return music.play(end.winner === view.seat ? 'win' : 'lose');
    if (sending) {
        const me = fresh.filter(e => e.seat === view.seat);
        if (me.some(e => e.type === 'roll')) return music.play('dice');
        if (me.some(e => e.type === 'attack')) return music.play('capture');
        if (me.some(e => (e.type === 'vp' || e.type === 'energy') && e.n > 0)) return music.play('gain');
        return music.play(COMMAND_SOUNDS[sending.type] ?? 'place');
    }
    const wasMine = before?.decision && before.decision.seat === before.seat;
    if (mine() && !wasMine) return music.play('turn');
    if (fresh.some(e => e.type === 'damage' && e.seat === view.seat)) return music.play('pay');
    if (fresh.some(e => e.seat !== undefined && e.seat !== view.seat)) music.play('notify');
}

function onError(message) {
    music.play('error');
    say(message);
    render(); // 断られた判断の窓を出し直す
    const html = `<div class="error">${escapeHtml(message)}</div>`;
    $('feed').innerHTML = html;
    if ($('decide-dialog').open) $('decide-body').insertAdjacentHTML('afterbegin', html);
}

function send(command) {
    if (!controller) return;
    sending = command;
    try {
        controller.send(command);
    } finally {
        sending = null;
    }
}

// ---------- 描画 ----------

function render() {
    if (!view) return;
    const key = `${view.turnNo}`;
    if (ui.key !== key) ui = { ...freshUi(), key };
    // 振り直しのあとは、残していないダイスの印を外す（残したダイスはそのまま）
    renderStatus();
    renderMonsters();
    renderMarket();
    renderTable();
    renderMyCards();
    renderDecision();
    renderHint();
}

// 終わったら、動きが終わってから結果を出す（動きを始めたあとで呼ぶ）
function checkEnd() {
    if (!view || view.phase !== 'end' || resultShown) return;
    resultShown = true;
    recordLocalResult();
    const current = controller;
    Motion.afterIdle(() => {
        if (controller === current) showResult();
    }, 700);
}

// ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
// id はシードから作る（同じ対戦を2回数えない）。全員の体力が0で終わったときは引き分け
function recordLocalResult() {
    if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
    const outcome = view.winner === null ? 'draw' : view.winner === view.seat ? 'win' : 'loss';
    recordResult({ game: 'king-of-tokyo', id: `king-of-tokyo-${controller.game.options.seed}`, outcome });
}

function renderStatus() {
    const d = view.decision;
    let text;
    if (view.phase === 'end') text = view.winner === null ? '全員の体力が0' : `${nameOf(view.winner)}の勝ち`;
    else if (!d) text = '';
    else if (d.seat === view.seat && view.current === view.seat) text = { roll: 'あなたの番：ダイス', buy: 'あなたの番：カードを買う' }[d.kind] ?? 'あなたの番';
    else if (d.seat === view.seat) text = 'あなたが決める番';
    else text = `${nameOf(view.current)}の番`;
    $('status').textContent = text;
    followEvents(view.events, e => describeEvent(e, view));
    follow('turn', view.phase !== 'end' && d?.seat === view.seat ? text : '', `${view.turnNo}:${d?.kind}`);
}

function renderMonsters() {
    $('monsters').dataset.count = view.players.length;
    $('monsters').innerHTML = view.players.map(p => {
        const where = view.tokyo.city === p.id ? '<span class="tokyo-badge">東京</span>' : view.tokyo.bay === p.id ? '<span class="tokyo-badge bay">湾</span>' : '';
        const tokens = [p.poison ? `<span class="tok">毒${p.poison}</span>` : '', p.shrink ? `<span class="tok">縮${p.shrink}</span>` : ''].join('');
        const cls = ['mon', p.id === view.current ? 'current' : '', p.id === view.seat ? 'me' : '', p.alive ? '' : 'dead', p.inTokyo ? 'in-tokyo' : ''].join(' ');
        return `<button class="${cls}" data-seat="${p.id}" style="--c:${monsterOf(p.monster).color}">
            <span class="mon-face">${monsterSvg(p.monster, 34)}${where}</span>
            <span class="mon-info">
                <span class="mon-name">${escapeHtml(p.id === view.seat ? (currentUser() || 'あなた') : p.name)}</span>
                <span class="mon-stats"><span data-stat="vp">${icon.vp}${p.vp}</span><span data-stat="hp">${icon.hp}${p.alive ? p.health : 0}</span><span data-stat="energy">${icon.energy}${p.energy}</span></span>
                <span class="mon-extra">${p.cards.length ? `<span class="tok cards">カード${p.cards.length}</span>` : ''}${tokens}${p.alive ? '' : '<span class="tok">退場</span>'}</span>
            </span>
        </button>`;
    }).join('');
}

function cardHtml(id, { cost, selected, disabled, cls = '' } = {}) {
    const c = cardOf(id);
    return `<button class="pcard ${c.kind} ${selected ? 'selected' : ''} ${disabled ? 'disabled' : ''} ${cls}" data-card="${id}">
        <span class="pc-head"><span class="pc-cost">${icon.energy}${cost ?? c.cost}</span><span class="pc-kind">${c.kind === 'keep' ? '持続' : '使い捨て'}</span></span>
        <span class="pc-name">${c.name}</span>
        <span class="pc-text">${c.text}</span>
    </button>`;
}

function renderMarket() {
    const buying = mine('buy');
    const energy = view.players[view.seat].energy;
    $('market').innerHTML = view.market.map(id => {
        const cost = buying ? view.options.costs[id] : cardOf(id).cost;
        return cardHtml(id, { cost, selected: ui.card === id, disabled: buying && cost > energy });
    }).join('') + `<div class="deck-count" title="山札">${view.deckCount}</div>`;
}

function renderTokyo() {
    const slot = (label, seat, where) => `<div class="tz-slot ${seat === null ? 'empty' : ''}" data-where="${where}">
        <span class="tz-label">${label}</span>
        ${seat === null ? '<span class="tz-empty">空き</span>' : `${monsterSvg(view.players[seat].monster, 46)}<span class="tz-name">${escapeHtml(nameOf(seat))}</span>`}
    </div>`;
    $('tokyo').innerHTML = slot('東京', view.tokyo.city ?? null, 'city') + (view.bayInUse ? slot('東京湾', view.tokyo.bay ?? null, 'bay') : '');
}

function renderTable() {
    renderTokyo();
    const rolling = mine('roll');
    const dice = view.dice;
    $('dice').innerHTML = dice.map((f, i) => {
        const kept = rolling && ui.kept.has(i);
        const picking = rolling && ui.change && ui.change.index === null;
        const chosen = rolling && ui.change && ui.change.index === i;
        return `<button class="die-btn ${kept ? 'kept' : ''} ${picking ? 'picking' : ''} ${chosen ? 'chosen' : ''}" data-die="${i}" ${rolling ? '' : 'tabindex="-1"'} aria-label="${FACE_NAMES[f]}${kept ? '（残す）' : ''}">${dieSvg(f, 42)}</button>`;
    }).join('') || '<span class="muted">ダイスなし</span>';
    // 最近の出来事（2 行）
    const lines = view.events.filter(e => e.turn === view.turnNo || e.turn === view.turnNo - 1).map(e => describeEvent(e, view)).filter(Boolean);
    const hits = view.current === view.seat && view.phase !== 'end' && memo.hits.length
        ? `<div class="incoming">前の番から：${escapeHtml(memo.hits.join('・'))}</div>` : '';
    $('feed').innerHTML = hits + lines.slice(-4).map(l => `<div>${escapeHtml(l)}</div>`).join('');
    renderActions();
    // 欄に収まらない古い行は消す（半分だけ見える行を残さない）
    const feed = $('feed');
    const linesHeight = () => [...feed.children].reduce((sum, el) => sum + el.offsetHeight, 0);
    const keep = hits ? 1 : 0;
    while (feed.children.length > keep && linesHeight() > feed.clientHeight + 1) feed.children[keep].remove();
}

function renderActions() {
    const el = $('actions');
    const me = view.players[view.seat];
    if (view.phase === 'end') {
        el.innerHTML = '<button class="primary" data-act="result">結果</button>';
        return;
    }
    if (mine('roll')) {
        const o = view.options;
        if (ui.change) {
            const faces = ui.change.card === 'herdCuller' ? ['1'] : FACES;
            el.innerHTML = ui.change.index === null
                ? '<div class="hint">変えるダイスを押す</div><button class="secondary" data-act="cancelChange">やめる</button>'
                : `<div class="face-pick">${faces.map(f => `<button class="face-btn" data-face="${f}">${dieSvg(f, 34)}</button>`).join('')}</div><button class="secondary" data-act="cancelChange">やめる</button>`;
            return;
        }
        const rerollable = dice => dice.some((_, i) => !ui.kept.has(i));
        const left = view.rerollsLeft;
        const extra = left === 0 ? (me.smoke > 0 ? '煙幕' : o.energyDrink && me.energy >= 1 ? '1⚡' : o.dweller ? '3だけ' : '') : `あと${left}回`;
        const changeCards = [o.herdCuller && ['herdCuller', '間引き'], o.plotTwist && ['plotTwist', 'どんでん返し'], o.stretchy && ['stretchy', '伸縮（2⚡）']].filter(Boolean);
        el.innerHTML = `
            ${changeCards.length ? `<div class="change-row">${changeCards.map(([k, l]) => `<button class="chip" data-change="${k}">${l}</button>`).join('')}</div>` : ''}
            <div class="btn-row">
                ${hintButton()}
                <button class="secondary" data-act="reroll" ${o.canReroll || o.dweller ? '' : 'disabled'} ${rerollable(view.dice) ? '' : 'disabled'}>振り直す<small>${extra}</small></button>
                <button class="primary" data-act="resolve">決定</button>
            </div>`;
        return;
    }
    if (mine('buy')) {
        const o = view.options;
        const sel = ui.card ? `<div class="sel">${escapeHtml(cardOf(ui.card).name)}：${escapeHtml(cardOf(ui.card).text)}</div>` : '<div class="hint">買うカードを選ぶ</div>';
        const others = (o.fromOthers?.length || o.top) ? '<button class="chip" data-act="otherBuys">ほかの買い方</button>' : '';
        const canBuy = ui.card && view.market.includes(ui.card) && o.costs[ui.card] <= me.energy;
        el.innerHTML = `${sel}<div class="btn-row">
            ${hintButton()}
            <button class="primary" data-act="buy" ${canBuy ? '' : 'disabled'}>買う</button>
            <button class="secondary" data-act="sweep" ${o.canSweep ? '' : 'disabled'}>流す<small>2⚡</small></button>
            <button class="tertiary" data-act="endBuy">終える</button>
        </div>${others}`;
        return;
    }
    const d = view.decision;
    const who = d ? nameOf(d.seat) : '';
    const doing = d ? { roll: 'ダイスを振っています', buy: 'カードを選んでいます', yield: '東京を明け渡すか考えています', wings: '翼を使うか考えています', psychicProbe: '念力探査を使うか考えています', opportunist: 'カードを買うか考えています', mimic: 'ものまねを選んでいます', metamorph: '変態を使うか考えています', healingRay: '癒しの光線を使っています' }[d.kind] : '';
    const rapid = me.alive && me.cards.some(id => keyOf(id) === 'rapidHealing') && me.energy >= 2 && me.health < me.maxHealth ? '<button class="chip" data-act="rapidHeal">急速回復（2⚡で体力回復）</button>' : '';
    el.innerHTML = `<div class="hint">${escapeHtml(who)}が${doing}</div>${rapid}`;
}

function renderMyCards() {
    const me = view.players[view.seat];
    const rapid = mine() && me.alive && me.cards.some(id => keyOf(id) === 'rapidHealing') && me.energy >= 2 && me.health < me.maxHealth;
    $('my-cards').innerHTML = (rapid ? '<button class="chip" data-act="rapidHeal">急速回復（2⚡で体力回復）</button>' : '')
        + (me.cards.length ? me.cards.map(id => `<button class="card-chip ${cardOf(id).kind}" data-mycard="${id}">${cardOf(id).name}${keyOf(id) === 'smokeCloud' ? `（煙${me.smoke}）` : keyOf(id) === 'batteryMonster' ? `（${me.battery}⚡）` : keyOf(id) === 'mimic' && me.mimic ? `→${cardOf(me.mimic.card).name}` : ''}</button>`).join('') : '<span class="muted">カードなし</span>');
}

// ---------- 判断のダイアログ ----------

// 癒しの光線で、その相手に配れる上限（減っている体力と、払えるエネルギーまで。game.js の validate と同じ）
const rayLimit = seat => Math.max(0, Math.min(view.players[seat].maxHealth - view.players[seat].health, Math.ceil(view.players[seat].energy / 2)));

// 自分が窓で答える判断があるか
const needsAnswer = () => {
    const d = view?.decision;
    return Boolean(d && d.seat === view.seat && !['roll', 'buy'].includes(d.kind) && view.phase !== 'end');
};

function renderDecision() {
    const dialog = $('decide-dialog');
    const d = view.decision;
    if (!needsAnswer()) {
        if (dialog.open) dialog.close();
        return;
    }
    const me = view.players[view.seat];
    let title = '';
    let body = '';
    switch (d.kind) {
        case 'yield':
            title = view.tokyo.bay === view.seat ? '東京湾を明け渡す？' : '東京を明け渡す？';
            body = `<p>${escapeHtml(nameOf(d.attacker))}の攻撃 ${d.damage}。体力 ${me.health} → ${Math.max(0, me.health - d.damage)}</p>
                <div class="big-choices"><button class="secondary big" data-answer="stay">残る</button><button class="primary big" data-answer="yield">明け渡す</button></div>`;
            break;
        case 'wings':
            title = '翼を使う？';
            body = `<p>2エネルギーで、この番は体力を失いません（攻撃 ${d.damage}）。</p>
                <div class="big-choices"><button class="secondary big" data-answer="no">使わない</button><button class="primary big" data-answer="yes">使う</button></div>`;
            break;
        case 'psychicProbe':
            title = '念力探査';
            body = `<p>${escapeHtml(nameOf(view.current))}のダイスを1つ振り直させられます（ハートが出たらカードを捨てる）。</p>
                <div class="probe-dice">${view.dice.map((f, i) => `<button class="die-btn" data-probe="${i}">${dieSvg(f, 40)}</button>`).join('')}</div>
                <button class="secondary wide" data-answer="noProbe">使わない</button>`;
            break;
        case 'opportunist':
            title = '機会主義：すぐ買う？';
            body = `<div class="card-list">${d.cards.map(id => cardHtml(id, { cls: 'pick' })).join('')}</div><button class="secondary wide" data-answer="noBuy">買わない</button>`;
            break;
        case 'mimic':
            title = d.move ? 'ものまねを選び直す？（1エネルギー）' : 'ものまねするカード';
            body = `<div class="target-list">${d.targets.map((t, i) => `<button class="chip target" data-mimic="${i}">${escapeHtml(nameOf(t.seat))}：${cardOf(t.card).name}<small>${cardOf(t.card).text}</small></button>`).join('')}</div>
                <button class="secondary wide" data-answer="noMimic">${d.move ? '選び直さない' : '選ばない'}</button>`;
            break;
        case 'metamorph':
            title = '変態：カードを捨ててエネルギーにする？';
            body = `<div class="target-list">${me.cards.map(id => `<label class="check"><input type="checkbox" data-meta="${id}"> ${cardOf(id).name}（${cardOf(id).cost}⚡）</label>`).join('')}</div>
                <button class="primary wide" data-answer="metamorph">決める</button>`;
            break;
        case 'healingRay': {
            title = '癒しの光線';
            body = `<p>ハート ${d.hearts} つを、ほかのモンスターの回復に使えます（相手は1体力につき2エネルギーを払う）。残りは自分の回復に使います。</p>
                <div class="target-list">${d.targets.map(t => `<div class="stepper" data-ray="${t}"><span>${escapeHtml(nameOf(t))}<small>（${view.players[t].energy}⚡・体力${view.players[t].health}・上限${rayLimit(t)}）</small></span><button class="step" data-step="-1" aria-label="減らす">−</button><b>${ui.ray[t] ?? 0}</b><button class="step" data-step="1" aria-label="増やす">＋</button></div>`).join('')}</div>
                <button class="primary wide" data-answer="ray">決める</button>`;
            break;
        }
        default:
            break;
    }
    $('decide-title').textContent = title;
    $('decide-body').innerHTML = `${body}<div class="hint-row">${hintButton()}</div>`;
    if (!dialog.open) {
        controller?.pause();
        dialog.showModal();
    }
}

function answerDecision(target) {
    const d = view.decision;
    if (!d || d.seat !== view.seat) return;
    const a = target.dataset.answer;
    let command = null;
    if (target.dataset.probe !== undefined) command = { type: 'probe', index: Number(target.dataset.probe) };
    else if (target.dataset.mimic !== undefined) command = { type: 'mimic', target: d.targets[Number(target.dataset.mimic)] };
    else if (target.dataset.card && d.kind === 'opportunist') command = { type: 'opportunist', card: target.dataset.card };
    else if (a === 'stay' || a === 'yield') command = { type: 'yield', yes: a === 'yield' };
    else if (a === 'yes' || a === 'no') command = { type: 'wings', yes: a === 'yes' };
    else if (a === 'noProbe') command = { type: 'probe', index: null };
    else if (a === 'noBuy') command = { type: 'opportunist', card: null };
    else if (a === 'noMimic') command = { type: 'mimic', target: null };
    else if (a === 'metamorph') command = { type: 'metamorph', cards: [...document.querySelectorAll('[data-meta]:checked')].map(x => x.dataset.meta) };
    else if (a === 'ray') {
        const give = {};
        d.targets.forEach(t => { if (ui.ray[t] > 0) give[t] = ui.ray[t]; });
        command = { type: 'healingRay', give };
    }
    if (!command) return;
    $('decide-dialog').close('sent'); // 答えて閉じた印（開き直さない）
    send(command);
}

// ---------- ほかのダイアログ ----------

function openDialog(id) {
    const dialog = $(id);
    if (dialog.open) return;
    controller?.pause();
    dialog.showModal();
}

function setupDialogs() {
    document.querySelectorAll('dialog').forEach(dialog => {
        dialog.addEventListener('click', e => {
            if (dialog.id === 'decide-dialog') return; // 判断は答えで閉じる
            if (e.target === dialog || e.target.closest('[data-close]')) dialog.close();
        });
        dialog.addEventListener('cancel', e => { if (dialog.id === 'decide-dialog') e.preventDefault(); });
        dialog.addEventListener('close', () => {
            if (![...document.querySelectorAll('dialog')].some(d => d.open)) controller?.resume();
        });
    });
    // Esc や「戻る」で閉じたら、まだ答える番なら開き直す（答えを送って閉じたときは除く）
    $('decide-dialog').addEventListener('close', () => {
        const dialog = $('decide-dialog');
        if (dialog.returnValue === 'sent') {
            dialog.returnValue = '';
            return;
        }
        if (!dialog.open && controller && scene === 'game' && needsAnswer()) render();
    });
    $('help-content').innerHTML = helpMarkup();
}

function showInfo(title, html) {
    $('info-title').textContent = title;
    $('info-body').innerHTML = html;
    openDialog('info-dialog');
}

function showMonster(seat) {
    const p = view.players[seat];
    const cards = p.cards.map(id => `<div class="info-card"><b>${cardOf(id).name}</b>（${cardOf(id).cost}⚡・${cardOf(id).kind === 'keep' ? '持続' : '使い捨て'}）<div>${cardOf(id).text}</div></div>`).join('') || '<p class="muted">カードなし</p>';
    showInfo(`${nameOf(seat)}（${monsterOf(p.monster).name}）`, `<p class="info-stats">${icon.vp}${p.vp}　${icon.hp}${p.health}/${p.maxHealth}　${icon.energy}${p.energy}${p.poison ? `　毒${p.poison}` : ''}${p.shrink ? `　縮小${p.shrink}` : ''}</p>${cards}`);
}

function openOtherBuys() {
    const o = view.options;
    const list = [];
    if (o.top) list.push(`<div class="info-card"><b>山札の一番上：${cardOf(o.top.card).name}</b>（${o.top.cost}⚡）<div>${cardOf(o.top.card).text}</div><button class="primary" data-other="top">買う</button></div>`);
    o.fromOthers.forEach((f, i) => list.push(`<div class="info-card"><b>${escapeHtml(nameOf(f.seat))}の${cardOf(f.card).name}</b>（${f.cost}⚡を持ち主に払う）<div>${cardOf(f.card).text}</div><button class="primary" data-other="${i}">買う</button></div>`));
    showInfo('ほかの買い方', list.join(''));
}

function openLog() {
    const lines = view.events.map(e => describeEvent(e, view)).filter(Boolean);
    $('log-list').innerHTML = lines.map(l => `<li>${escapeHtml(l)}</li>`).join('');
    openDialog('log-dialog');
    const body = $('log-dialog').querySelector('.dialog-body');
    body.scrollTop = body.scrollHeight;
}

function showResult() {
    if (!view || view.phase !== 'end' || scene !== 'game') return;
    $('result-title').textContent = view.winner === null ? '全員の体力が0になった' : view.winner === view.seat ? 'あなたの勝ち' : `${nameOf(view.winner)}の勝ち`;
    const ranked = [...view.players].sort((a, b) => (b.id === view.winner) - (a.id === view.winner) || b.alive - a.alive || b.vp - a.vp);
    const end = view.events.find(e => e.type === 'end');
    const notes = [];
    if (end && view.winner !== null) notes.push(end.reason === 'points' ? '20勝利点に到達' : '最後の1体になった');
    const me = view.players[view.seat];
    if (me && !me.alive && memo.ko) notes.push(`あなたは${memo.ko}で退場`);
    $('result-body').innerHTML = notes.map(n => `<p class="result-note">${escapeHtml(n)}</p>`).join('') + ranked.map(p => `<div class="result-row${p.id === view.seat ? ' me' : ''}">${monsterSvg(p.monster, 30)}<span class="rr-name">${escapeHtml(nameOf(p.id))}</span><span>${icon.vp}${p.vp}</span><span>${icon.hp}${p.alive ? p.health : 0}</span>${p.alive ? '' : '<span class="muted">退場</span>'}</div>`).join('');
    openDialog('result-dialog');
}

// ---------- 準備 ----------

function setup() {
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
    $('open-log').addEventListener('click', openLog);
    $('home').addEventListener('click', goHome);
    $('monsters').addEventListener('click', e => {
        const b = e.target.closest('[data-seat]');
        if (b) showMonster(Number(b.dataset.seat));
    });
    $('market').addEventListener('click', e => {
        const b = e.target.closest('[data-card]');
        if (!b) return;
        if (mine('buy')) {
            ui.card = ui.card === b.dataset.card ? null : b.dataset.card;
            render();
        } else {
            const c = cardOf(b.dataset.card);
            showInfo(c.name, `<p>${c.cost}⚡・${c.kind === 'keep' ? '持続' : '使い捨て'}</p><p>${c.text}</p>`);
        }
    });
    $('dice').addEventListener('click', e => {
        const b = e.target.closest('[data-die]');
        if (!b || !mine('roll')) return;
        const i = Number(b.dataset.die);
        if (ui.change) {
            ui.change.index = i;
            render();
            return;
        }
        music.play(ui.kept.has(i) ? 'cancel' : 'select');
        if (ui.kept.has(i)) ui.kept.delete(i);
        else ui.kept.add(i);
        render();
    });
    $('actions').addEventListener('click', e => {
        const face = e.target.closest('[data-face]');
        if (face && ui.change) {
            const { card, index } = ui.change;
            ui.change = null;
            send({ type: 'change', index, face: face.dataset.face, card });
            return;
        }
        const change = e.target.closest('[data-change]');
        if (change) {
            ui.change = { card: change.dataset.change, index: null };
            render();
            return;
        }
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        if (act === 'hint') return showHint();
        // キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
        if ((act === 'endBuy' || act === 'sweep') && e.detail > 0 && performance.now() < buyGuardUntil) return;
        if (act === 'reroll') {
            // 素早い二度押しで、振り直しを2回使わない
            if (e.detail > 0 && performance.now() < rerollGuardUntil) return;
            rerollGuardUntil = performance.now() + REROLL_GUARD_MS;
            const dice = view.dice.map((_, i) => i).filter(i => !ui.kept.has(i));
            send({ type: 'reroll', dice });
        } else if (act === 'resolve') send({ type: 'resolve' });
        else if (act === 'cancelChange') { ui.change = null; render(); } else if (act === 'buy' && ui.card) { const card = ui.card; ui.card = null; send({ type: 'buy', card }); } else if (act === 'sweep') { ui.card = null; send({ type: 'sweep' }); } else if (act === 'endBuy') { ui.card = null; send({ type: 'endBuy' }); } else if (act === 'otherBuys') openOtherBuys();
        else if (act === 'rapidHeal') send({ type: 'rapidHeal' });
        else if (act === 'result') showResult();
    });
    $('my-cards').addEventListener('click', e => {
        if (e.target.closest('[data-act="rapidHeal"]')) { send({ type: 'rapidHeal' }); return; }
        const b = e.target.closest('[data-mycard]');
        if (b) { const c = cardOf(b.dataset.mycard); showInfo(c.name, `<p>${c.text}</p>`); }
    });
    $('info-body').addEventListener('click', e => {
        const b = e.target.closest('[data-other]');
        if (!b) return;
        $('info-dialog').close();
        const o = view.options;
        if (b.dataset.other === 'top') send({ type: 'buyTop' });
        else { const f = o.fromOthers[Number(b.dataset.other)]; send({ type: 'buyFrom', seat: f.seat, card: f.card }); }
    });
    $('decide-body').addEventListener('click', e => {
        const step = e.target.closest('[data-step]');
        if (step) {
            // 癒しの光線：配るハートの合計は、出たハートの数まで
            const row = step.closest('[data-ray]');
            const seat = Number(row.dataset.ray);
            const total = Object.values(ui.ray).reduce((sum, k) => sum + k, 0);
            const delta = Number(step.dataset.step);
            const next = (ui.ray[seat] ?? 0) + delta;
            if (next < 0 || (delta > 0 && (total >= view.decision.hearts || next > rayLimit(seat)))) return;
            ui.ray[seat] = next;
            row.querySelector('b').textContent = next;
            return;
        }
        if (e.target.closest('[data-act="hint"]')) return showHint();
        const b = e.target.closest('[data-answer], [data-probe], [data-mimic], .pick');
        if (b) answerDecision(b);
    });
    $('again').addEventListener('click', () => {
        $('result-dialog').close();
        if (controller?.isOnline) online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        else playAgain();
    });
    $('result-home').addEventListener('click', () => {
        $('result-dialog').close();
        if (controller?.isOnline) online.leave();
        else goHome();
    });

    // ページの拡大を止める
    preventZoom();
    document.addEventListener('contextmenu', e => {
        if (!e.target.closest('input, textarea')) e.preventDefault();
    });

    showScene('title');
    // 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
    online.boot();
    registerServiceWorker();
    // 確かめるときに使う
    window.__app = { get controller() { return controller; }, get view() { return view; }, get ui() { return ui; }, online, startGame, send };
}

setup();
