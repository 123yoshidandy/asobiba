/**
 * 画面の進行：タイトル → ゲーム → 結果
 * ゲームの状態はコントローラーのビューだけを見て描く（オンライン対戦のコントローラーに差し替えられるように）
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { notifyBrokenSave, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { CARDS, POKEMON, ROLES, STATUSES, TYPES, ELEMENTS, ABILITIES, WEATHERS, nextStage } from './data.js';
import { spritesMarkup, icon, weatherMark, cardArt, monArt, titleArt } from './art.js';
import { helpMarkup } from './help.js';
import { normalizeLevel } from './cpu-player.js';
import { createSeed } from './random.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import * as PieceMotion from './piece-motion.js';
import { tooSoon, questionKey } from './tap-guard.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const $ = id => document.getElementById(id);
const SETTINGS_KEY = 'omaroke.settings.v1';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
const RESULT_DELAY_MS = 900;
// 確かめるときだけ、URL の ?cpuDelay=ミリ秒 で CPU の間隔を変えられる
const CPU_DELAY = Number(new URLSearchParams(location.search).get('cpuDelay')) || undefined;

const store = {
    load(key) {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    save(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できなくても遊べる */ }
    }
};

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let settings = { count: 5, mode: 'basic', level: 'normal', ...store.load(SETTINGS_KEY) };
settings.level = normalizeLevel(settings.level); // 旧い保存の hard などは今の id に直す
let controller = null;
let view = null;
let prevView = null;
let ui = freshUi();
let cancelResult = null;
let sending = false; // 自分の操作を送っている間（その音は送った側で鳴らす）
let quietAt = -Infinity; // 答えた・問いが出た時刻（直後の click は、続けて押した分とみなす）
let asked = '';

// オンライン対戦（入口とロビーは netplay-lobby.js の画面）。足りない席は CPU
const online = new NetplayLobby({
    title: 'お前、もしかしてロケット団？',
    game: 'omaroke',
    serverUrl: getServerUrl(),
    cpuStepDelayMs: CPU_STEP_DELAY_MS,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    settings: [
        { key: 'mode', label: 'ルール', options: [{ value: 'basic', label: '基本ルール' }, { value: 'expert', label: '玄人ルール' }] },
        { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }
    ],
    onStart: (next) => beginGame(next),
    onUpdate: () => onUpdate(),
    onError: (message) => onError(message),
    onExit: () => {
        controller = null;
        cancelResult?.();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        showScene('title');
    }
});

function freshUi() {
    // ask：「どちらに？」を聞いている間の { kind: 'heal' | 'candy' | 'evolve', seat }
    return { key: null, card: null, band: false, picks: [], choose: [], ask: null };
}

const nameOf = seat => (seat === view.you ? escapeHtml(currentUser() || 'あなた') : escapeHtml(view.players[seat].name));
const monOf = seat => {
    const p = view.players[seat];
    return p.pokemon[p.battle] ?? null;
};
const cardInHand = id => view.hand.find(c => c.id === id);
const handHas = key => view.hand.some(c => c.key === key);

// ---------- 画面の切り替え ----------

function showScene(name) {
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
    if (name === 'title') renderTitle();
}

function renderTitle() {
    const mark = (id, attr, value) => document.querySelectorAll(`#${id} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset[attr] === String(value))));
    mark('player-count', 'count', settings.count);
    mark('rule-mode', 'mode', settings.mode);
    mark('cpu-level', 'level', settings.level);
    $('resume').hidden = !peekSavedGame();
    $('start').className = $('resume').hidden ? 'primary big' : 'secondary big'; // 途中の対局があるときは「続きから」が主
    $('online-button').hidden = !online.available;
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
    return { players, options: { seed: createSeed(), mode: settings.mode, level: settings.level } };
}

function startGame(setup) {
    let next;
    try {
        next = new LocalGameController(setup, { onUpdate, onError }, { cpuDelay: CPU_DELAY });
    } catch (error) {
        console.warn(error);
        clearSavedGame();
        next = new LocalGameController(newSetup(), { onUpdate, onError }, { cpuDelay: CPU_DELAY });
    }
    beginGame(next);
}

// ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
function beginGame(next) {
    if (controller !== next) controller?.stop();
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    cancelResult?.();
    controller = next;
    view = controller.getView();
    prevView = null;
    animateNext = false; // 前の対戦の画面との差も動かさない
    ui = freshUi();
    hint = null; // 前の対戦のおすすめを持ち越さない
    asked = '';
    quietAt = -Infinity;
    showScene('game');
    render();
    if (view.phase === 'end') showResult();
}

function goHome() {
    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    if (controller?.isOnline) return online.confirmLeave();
    controller?.stop();
    controller = null;
    cancelResult?.();
    showScene('title');
}

// ---------- 更新 ----------

// ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
// id はシードから作る（同じ対戦を2回数えない）。勝ちはチーム単位（winners にチームの全員が入る）
let recordedController = null;
function recordLocalResult() {
    if (!controller || controller.isOnline || recordedController === controller || view.phase !== 'end') return;
    recordedController = controller;
    recordResult({
        game: GAME,
        id: `${GAME}-${controller.game.options.seed}`,
        outcome: outcomeFromWinners(view.winners, controller.humanSeat, controller.game.players.length)
    });
}

function onUpdate() {
    if (!controller) return;
    prevView = view;
    view = controller.getView();
    const question = questionKey(view);
    if (question && question !== asked) quietAt = performance.now();
    asked = question;
    render();
    animateHits();
    playUpdateSound();
    recordLocalResult();
    if (view.phase === 'end' && prevView?.phase !== 'end') {
        cancelResult?.();
        // 動きが終わってから出す
        cancelResult = Motion.afterIdle(showResult, RESULT_DELAY_MS);
    }
}

// 1回の更新に1つの音。相手の手は知らせ、自分の番になったらチャイム、終わったら勝ち負け
function playUpdateSound() {
    if (view.phase === 'end') {
        if (prevView?.phase !== 'end') music.play(view.winners.includes(view.you) ? 'win' : 'lose');
        return;
    }
    if (sending) return;
    if (view.myAction && !prevView?.myAction) music.play('turn');
    else music.play('notify');
}

function onError(message) {
    music.play('error');
    const prompt = $('action').querySelector('.prompt');
    if (prompt) prompt.textContent = message;
}

function send(command) {
    ui = { ...freshUi(), key: ui.key };
    sending = true;
    if (command.type === 'respond') quietAt = performance.now();
    // 使うカードは、手札から相手（自分）の欄へ飛ばす（描き直す前に位置と見た目を覚える）
    const cardEl = command.type === 'play' ? document.querySelector(`#hand [data-card="${command.card}"]`) : null;
    const from = Motion.rectOf(cardEl);
    const html = cardEl?.outerHTML;
    const ok = controller.send(command);
    sending = false;
    if (ok && from && command.target !== undefined) {
        const to = command.target === view.you ? $('me') : document.querySelector(`#rivals [data-seat="${command.target}"]`);
        Motion.fly(from, to, { content: html, duration: 420 });
    }
    if (ok && view.phase !== 'end') music.play(command.type === 'play' || command.type === 'band' ? 'place' : 'select');
}

// ---------- 選ぶ操作 ----------

// 今、相手を選んでいるカード（または ちからのハチマキ）で選べる席
function targetSeats() {
    if (!view.options) return [];
    if (ui.band) return ui.picks.length === 2 ? view.options.bandTargets : [];
    if (ui.card === null) return [];
    return view.options.cards[ui.card]?.targets ?? [];
}

function selectCard(id) {
    if (view.prompt?.kind === 'trim' && view.myAction) {
        togglePick(id, view.prompt.count);
        return;
    }
    if (!view.options) return;
    if (ui.band && !view.options.bandReason) {
        togglePick(id, 2);
        return;
    }
    ui.band = false;
    ui.ask = null;
    ui.card = ui.card === id ? null : id;
    ui.picks = [];
    music.play(ui.card === null ? 'cancel' : 'select');
    render();
}

function togglePick(id, max) {
    if (ui.picks.includes(id)) ui.picks = ui.picks.filter(x => x !== id);
    else if (ui.picks.length < max) ui.picks = [...ui.picks, id];
    music.play('select');
    render();
}

function selectSeat(seat) {
    const seats = targetSeats();
    if (!seats.includes(seat)) {
        openDetail(seat);
        return;
    }
    ui.ask = null;
    if (ui.band) {
        send({ type: 'band', discards: ui.picks, target: seat });
        return;
    }
    const card = cardInHand(ui.card);
    if (card.key === 'zapdos') {
        ui.picks = ui.picks.includes(seat) ? ui.picks.filter(x => x !== seat) : [...ui.picks, seat].slice(-2);
        music.play('select');
        render();
        return;
    }
    const opt = view.options.cards[ui.card];
    const command = { type: 'play', card: ui.card, target: seat };
    // 玄人のキズぐすり：バトルとベンチの両方に使えるときは、どちらに使うかを聞く
    if (opt.slots) {
        const slots = opt.slots[seat] ?? [];
        if (slots.length > 1) return askSlot('heal', seat);
        command.slot = slots[0];
    }
    send(command);
}

function askSlot(kind, seat) {
    ui.ask = { kind, seat };
    music.play('select');
    render();
}

function chooseSlot(slot) {
    const { kind, seat } = ui.ask;
    if (kind === 'evolve') send({ type: 'end', evolve: slot });
    else if (kind === 'candy') send({ type: 'play', card: ui.card, slot });
    else send({ type: 'play', card: ui.card, target: seat, slot });
}

function useCard() {
    const card = cardInHand(ui.card);
    if (!card) return;
    if (card.key === 'zapdos') {
        if (ui.picks.length > 0) send({ type: 'play', card: card.id, targets: ui.picks });
        return;
    }
    const opt = view.options.cards[card.id];
    const command = { type: 'play', card: card.id };
    if (opt.slots) {
        if (opt.slots.length > 1) return askSlot('candy', view.you);
        command.slot = opt.slots[0];
    }
    send(command);
}

// おすすめの手を、選んだ状態にして光らせる（カードと相手、押すボタン）
let hint = null; // { key, command }
function showHint() {
    if (!view?.myAction || !controller) return;
    const c = controller.suggest();
    if (!c) return;
    ui = { ...freshUi(), key: ui.key, choose: ui.choose };
    if (c.type === 'choose') ui.choose = [...c.picks];
    if (c.type === 'play') {
        ui.card = c.card;
        if (c.targets) ui.picks = [...c.targets];
    }
    if (c.type === 'band') ui = { ...ui, band: true, picks: [...c.discards] };
    if (c.type === 'respond' && c.discards) ui.picks = [...c.discards];
    hint = { key: ui.key, command: c };
    music.play('select');
    render();
}

function renderHint() {
    const hintButton = $('hint');
    if (hintButton) hintButton.disabled = !view.myAction;
    const c = hint?.key === ui.key && view.myAction ? hint.command : null;
    if (!c) return;
    const mark = selector => document.querySelectorAll(selector).forEach(el => el.classList.add('suggested'));
    if (c.type === 'choose') mark('#choose [data-act="choose"]');
    // 「どちらに？」を聞いている間は、おすすめが実際に使うポケモンを光らせる
    const markSlot = (kind, slot) => {
        if (ui.ask?.kind !== kind) return false;
        mark(`#action [data-act="slot${slot}"]`);
        return true;
    };
    if (c.type === 'play') {
        if (ui.card !== c.card) return;
        if (markSlot('candy', c.slot)) return;
        if (c.target !== undefined && ui.ask?.seat === c.target && markSlot('heal', c.slot ?? view.players[c.target].battle)) return;
        if (c.target !== undefined) mark(`[data-seat="${c.target}"]`);
        else mark('#action [data-act="use"]');
    }
    if (c.type === 'band') mark(`[data-seat="${c.target}"]`);
    if (c.type === 'respond') mark(c.discards ? '#action [data-act="trim"]' : `[data-act="${c.choice}"]`);
    if (c.type === 'end' && c.evolve !== undefined && markSlot('evolve', c.evolve)) return;
    if (c.type === 'end') mark(`#action [data-act="${c.evolve !== undefined ? 'evolve' : 'end'}"]`);
    if (c.type === 'switch') mark('[data-act="switch"]');
}

function act(name) {
    if (name === 'hint') return showHint();
    const pr = view.prompt;
    switch (name) {
        case 'use': useCard(); break;
        case 'cancel': ui = { ...freshUi(), key: ui.key }; music.play('cancel'); render(); break;
        case 'band': ui = { ...freshUi(), key: ui.key, band: true }; render(); break;
        case 'switch': send({ type: 'switch' }); break;
        case 'end': send({ type: 'end' }); break;
        case 'evolve': {
            const slots = view.options.evolveSlots;
            if (slots.length > 1) { ui.card = null; ui.band = false; askSlot('evolve', view.you); }
            else send({ type: 'end', evolve: slots[0] });
            break;
        }
        case 'slot0': chooseSlot(0); break;
        case 'slot1': chooseSlot(1); break;
        case 'trim': if (ui.picks.length === pr.count) send({ type: 'respond', discards: ui.picks }); break;
        case 'choose': if (ui.choose.length === view.pick) send({ type: 'choose', picks: ui.choose }); break;
        default:
            // 答え：yokete・articuno・kurae・take・pass、またはカードの id
            send({ type: 'respond', choice: /^\d+$/.test(name) ? Number(name) : name });
    }
}

// ---------- 描画 ----------

function render() {
    if (!view) return;
    const key = `${view.phase}:${view.turn?.number}:${view.turn?.seat}:${view.prompt?.kind}:${view.myAction}`;
    if (ui.key !== key) ui = { ...freshUi(), key, choose: ui.choose };
    // 選んでいたカードが手札からなくなったら、選び直す
    if (ui.card !== null && !view.hand?.some(c => c.id === ui.card)) ui.card = null;
    // 描き直す前に手札・枚数・HP の位置を測り、描いたあとで前との差を動かす
    const before = animateNext ? PieceMotion.measure($('screen-game')) : null;
    animateNext = true;
    renderTop();
    renderRivals();
    renderTicker();
    renderMe();
    renderAction();
    renderHand();
    renderChoose();
    renderHint();
    PieceMotion.animate(before, $('screen-game'));
}

let animateNext = false;

// ダメージは、手を打った人から受けた人へ飛ぶ。自分の手のカードは send() が手札から飛ばす
function animateHits() {
    if (!prevView || !Motion.enabled() || prevView.phase !== 'play') return;
    const actor = prevView.turn?.seat;
    const boxOf = seat => (seat === view.you ? $('me') : document.querySelector(`#rivals [data-seat="${seat}"]`));
    view.players.forEach(p => {
        const old = prevView.players[p.id];
        const before = old?.pokemon[old.battle];
        const now = p.pokemon[p.battle];
        if (!before || !now || before.id !== now.id || now.hp >= before.hp || p.id === actor || actor === view.you) return;
        const from = boxOf(actor);
        const to = boxOf(p.id);
        if (!from || !to) return;
        const size = { width: 44, height: 28 };
        Motion.fly(from, to, { content: `<div class="hit-chip">-${before.hp - now.hp}</div>`, size, duration: 420, lift: false });
    });
}

function renderTop() {
    let text;
    if (view.phase === 'choose') text = '相棒を選ぶ';
    else if (view.phase === 'end') text = '決着';
    else text = view.turn.seat === view.you ? 'あなたの番' : `${nameOf(view.turn.seat)}の番`;
    $('turn-info').innerHTML = `<b>${text}</b>`;
    const w = view.lastWeather;
    $('deck-info').innerHTML = `${w ? `<span class="weather" title="さっきのおてんき：${WEATHERS[w.weather].name}">${weatherMark(w.weather)}</span>` : ''}<span class="deck" data-mk="deck" data-mv="${view.deckCount}">${icon('deck')}${view.deckCount}</span>`;
}

function roleIcon(p) {
    if (p.role) return `<span class="role-badge r-${p.role}" title="${ROLES[p.role].name}">${icon(p.role)}</span>`;
    return `<span class="role-badge r-unknown" title="役割は分からない">${icon('unknown')}</span>`;
}

function hpClass(seat, slot) {
    const before = prevView?.players[seat]?.pokemon[slot];
    const now = view.players[seat].pokemon[slot];
    if (!before || !now || before.id !== now.id) return '';
    return now.hp < before.hp ? ' hit' : now.hp > before.hp ? ' healed' : '';
}

function statusChip(m) {
    return m?.status ? `<span class="status s-${m.status}">${STATUSES[m.status].name}</span>` : '';
}

function renderRivals() {
    const n = view.players.length;
    const order = Array.from({ length: n - 1 }, (_, i) => (view.you + 1 + i) % n);
    const targets = targetSeats();
    $('rivals').style.setProperty('--cols', order.length <= 3 ? order.length : 3);
    $('rivals').innerHTML = order.map(seat => {
        const p = view.players[seat];
        const m = monOf(seat);
        const cls = ['rival',
            view.turn?.seat === seat && view.phase === 'play' ? 'turn' : '',
            !p.alive ? 'out' : '',
            targets.includes(seat) ? 'targetable' : '',
            ui.picks.includes(seat) && cuiCardKey() === 'zapdos' ? 'picked' : '',
            view.waitingOn === seat && view.prompt ? 'asked' : ''
        ].filter(Boolean).join(' ');
        let body;
        if (view.phase === 'choose') body = `<span class="rv-wait">${p.ready ? '選んだ' : '選んでいる…'}</span>`;
        else if (!m) body = '';
        else {
            const bench = p.pokemon.length > 1 ? p.pokemon[1 - p.battle] : null;
            body = `<span class="rv-mon">${monArt(m.id, 'mon-art small')}<span class="rv-mon-name">${POKEMON[m.id].name}</span></span>
                <span class="rv-foot">${statusChip(m)}${m.item ? `<span class="item-chip" title="${CARDS[m.item].name}">${icon(m.item)}</span>` : ''}${bench ? `<span class="bench-chip${bench.fainted ? ' fainted' : ''}${hpClass(seat, 1 - p.battle)}">${monArt(bench.id, 'mon-art tiny')}${bench.fainted ? '×' : bench.hp}</span>` : ''}<span class="rv-hand" data-mk="rvh-${seat}" data-mv="${p.handCount}">${icon('hand')}${p.handCount}</span></span>`;
        }
        const hp = m && view.phase !== 'choose' ? `<span class="rv-hp${hpClass(seat, p.battle)}">${m.hp}<small>/${m.maxHp}</small></span>` : '';
        return `<button type="button" class="${cls}" data-seat="${seat}">
            <span class="rv-head">${roleIcon(p)}<span class="rv-name">${escapeHtml(p.name)}</span>${hp}</span>
            ${body}
        </button>`;
    }).join('');
}

const cuiCardKey = () => (ui.card !== null ? cardInHand(ui.card)?.key : null);

function renderTicker() {
    const logs = view.logs.filter(l => l.kind !== 'turn').slice(-8);
    $('ticker').innerHTML = logs.map(l => `<p>${escapeHtml(l.text)}</p>`).join('');
}

function monLines(m) {
    const d = POKEMON[m.id];
    const move = `${d.move.name} ${d.move.damage}${d.move.hits > 1 ? `×${d.move.hits}` : ''}`;
    return { d, move };
}

function renderMe() {
    const me = view.players[view.you];
    const role = me.role;
    const roleHtml = `<span class="my-role r-${role}">${icon(role)}<b>${ROLES[role].name}</b></span>`;
    if (view.phase === 'choose' || me.pokemon.length === 0) {
        $('me').innerHTML = `<div class="me-card waiting">${roleHtml}</div>`;
        return;
    }
    const m = me.pokemon[me.battle];
    const { d, move } = monLines(m);
    const targets = targetSeats();
    const bench = me.pokemon.length > 1 ? me.pokemon[1 - me.battle] : null;
    const canSwitch = view.options?.canSwitch && ui.card === null && !ui.band;
    // まひ・ねむりで攻撃できない番は、はじめから出す
    const blocked = view.options?.attackBlocked && view.turn.attacks === 0 ? '<span class="status blocked">攻撃できない</span>' : '';
    $('me').innerHTML = `<button type="button" class="me-card${targets.includes(view.you) ? ' targetable' : ''}${!me.alive ? ' out' : ''}${view.turn?.seat === view.you && view.phase === 'play' ? ' turn' : ''}" data-seat="${view.you}">
        <span class="me-top">${roleHtml}<span class="me-hand" data-mk="meh" data-mv="${me.handCount}">${icon('hand')}${me.handCount}</span></span>
        <span class="me-mon${hpClass(view.you, me.battle)}">
            ${monArt(m.id)}
            <span class="me-info">
                <span class="me-name">${d.name}<small>Lv${d.level}・${TYPES[d.type]}</small></span>
                <span class="me-move">${move}${d.ability ? `<small>${ABILITIES[d.ability].name}</small>` : ''}</span>
                <span class="me-chips">${statusChip(m)}${blocked}${m.item ? `<span class="item-chip wide">${icon(m.item)}${CARDS[m.item].name}</span>` : ''}</span>
            </span>
            <span class="me-hp"><b>${m.hp}</b><small>/${m.maxHp}</small></span>
        </span>
    </button>
    ${bench ? `<div class="me-bench"><span class="bench-label">ベンチ</span>${monArt(bench.id, 'mon-art small')}<span class="bench-name">${POKEMON[bench.id].name}</span><span class="bench-hp${hpClass(view.you, 1 - me.battle)}">${bench.fainted ? 'ひんし' : `${bench.hp}/${bench.maxHp}`}</span>${canSwitch ? `<button type="button" class="small-button" data-act="switch">${icon('swap')}交代</button>` : ''}</div>` : ''}`;
}

function buttons(list) {
    return list.map(([act, label, cls = 'primary', disabled = false]) => `<button type="button" class="${cls}" data-act="${act}"${disabled ? ' disabled' : ''}>${label}</button>`).join('');
}

function renderAction() {
    const el = $('action');
    const pr = view.prompt;
    let text = '';
    let list = [];
    if (view.phase === 'end') {
        text = view.winners.includes(view.you) ? 'あなたの勝ち' : '決着';
        list = [['result', '結果']];
    } else if (view.phase === 'choose') {
        text = view.offers ? '' : 'ほかの人を待っています';
    } else if (view.myAction && pr) {
        ({ text, list } = promptAction(pr));
    } else if (view.myAction && view.options) {
        ({ text, list } = turnAction());
    } else {
        text = view.waitingOn !== null ? `${nameOf(view.waitingOn)}が考えています` : 'ほかの人の答えを待っています';
    }
    // ヒントのボタン（自分が答える番だけ）
    // ヒントはローカル対戦だけ
    const hintButton = view.myAction && view.phase !== 'end' && view.phase !== 'choose' && !controller?.isOnline ? HINT_BUTTON : '';
    // きのみ大豊作：めくった札は手札の上の段に出し、自分の手札は見えるままにする
    const picks = view.myAction && pr?.kind === 'pick' ? `<div class="pick-row">${(view.cardRefs ?? []).map(c => cardButton(c, ['pickable'], `data-act="${c.id}"`)).join('')}</div>` : '';
    el.innerHTML = `<div class="prompt">${text}</div><div class="buttons">${hintButton}${buttons(list)}</div>${picks}`;
}

const HINT_BUTTON = '<button type="button" id="hint" class="icon-button" data-act="hint" aria-label="ヒント" title="おすすめの手"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></svg></button>';

// 答え待ちの案内で使う、イベントの短い呼び名
const EVENT_SHORT = { mewtwo: 'ミュウツー', zapdos: 'サンダー', moltres: 'ファイヤー', mrMime: 'バリヤード', farfetchd: 'カモネギ', jigglypuff: 'プリン', rival: 'ライバル' };

// 「受ける」のボタンには、実際に受けるダメージを添える（値はゲームが出す）
const takeLabel = pr => (Number.isInteger(pr.damage) ? `受ける<small>${pr.damage} ダメージ</small>` : '受ける');

const slotMon = (seat, slot) => POKEMON[view.players[seat].pokemon[slot].id];
const evolveName = slot => POKEMON[nextStage(view.players[view.you].pokemon[slot].id)].name;

// 「どちらに？」のボタン。回復は今の HP、進化は進化先の名前を添える
function slotButtons() {
    const { kind, seat } = ui.ask;
    const p = view.players[seat];
    return [0, 1].map(slot => {
        const m = p.pokemon[slot];
        const sub = kind === 'heal' ? `${slot === p.battle ? 'バトル' : 'ベンチ'} ${m.hp}/${m.maxHp}` : `→${evolveName(slot)}`;
        return [`slot${slot}`, `${slotMon(seat, slot).name}<small>${sub}</small>`];
    });
}

// 選んだ「使える」カードの説明。ふしぎなアメは、今のルールで起きることを短く
function cardHint(card, o) {
    if (card.key !== 'rareCandy') return CARDS[card.key].text;
    if (view.mode === 'basic') return '最大 HP +1（元の +2 まで）と HP 1 回復';
    if (o.slots.length > 1) return '進化させるポケモンを選ぶ';
    return `${slotMon(view.you, o.slots[0]).name}→${evolveName(o.slots[0])}に進化`;
}

function promptAction(pr) {
    const from = pr.from !== undefined ? nameOf(pr.from) : '';
    switch (pr.kind) {
        case 'dodge': {
            const head = pr.event ? `${EVENT_SHORT[pr.card]}の攻撃` : `${from}の${POKEMON[monOf(pr.from).id].move.name}${pr.hits > 1 ? `（${pr.hit + 1}/${pr.hits}）` : ''}`;
            const list = [];
            if (handHas('yokete') && monOf(view.you)?.status !== 'sleep') list.push(['yokete', 'よけて！']);
            if (pr.event && handHas('articuno')) list.push(['articuno', 'フリーザー', 'secondary']);
            list.push(['take', takeLabel(pr), 'danger']);
            return { text: head, list };
        }
        case 'discardAttack': {
            const head = pr.card === 'rival' ? `${from}とライバル対決` : 'ファイヤーの試練';
            const list = [];
            if (handHas('kurae')) list.push(['kurae', 'くらえ！']);
            if (pr.canShield && handHas('articuno')) list.push(['articuno', 'フリーザー', 'secondary']);
            list.push(['take', takeLabel(pr), 'danger']);
            return { text: head, list };
        }
        case 'shield':
            return { text: `${from}の${EVENT_SHORT[pr.card]}`, list: [['articuno', 'フリーザー'], ['pass', '使わない', 'secondary']] };
        case 'rescue': {
            const victim = view.players[pr.victim];
            const m = victim.pokemon[pr.slot];
            const list = [];
            for (const key of ['potion', 'revive']) {
                const card = view.hand.find(c => c.key === key);
                if (card) list.push([String(card.id), CARDS[key].name]);
            }
            list.push(['pass', '見送る', 'secondary']);
            return { text: `${nameOf(pr.victim)}の${POKEMON[m.id].name}がひんしになる`, list };
        }
        case 'pick':
            return { text: 'きのみ大豊作：1 枚取る', list: [] };
        case 'trim':
            return { text: `手札を ${pr.count} 枚捨てる`, list: [['trim', '捨てる', 'primary', ui.picks.length !== pr.count]] };
        default:
            return { text: '', list: [] };
    }
}

function turnAction() {
    const opt = view.options;
    if (ui.ask) return { text: 'どちらに？', list: [...slotButtons(), ['cancel', 'やめる', 'secondary']] };
    if (ui.band) {
        if (opt.bandReason) return { text: opt.bandReason, list: [['cancel', 'やめる', 'secondary']] };
        const text = ui.picks.length < 2 ? 'ちからのハチマキ：捨てる 2 枚を選ぶ' : '攻撃する相手を選ぶ';
        return { text, list: [['cancel', 'やめる', 'secondary']] };
    }
    if (ui.card !== null) {
        const card = cardInHand(ui.card);
        const def = CARDS[card.key];
        const o = opt.cards[card.id];
        const usable = o.usable || o.targets?.length > 0;
        // 使えないカードは、説明の代わりに理由を出す
        if (!usable) return { text: o.reason ?? def.text, list: [['cancel', 'やめる', 'secondary']] };
        if (card.key === 'zapdos') return { text: def.text, list: [['use', '使う', 'primary', ui.picks.length === 0], ['cancel', 'やめる', 'secondary']] };
        if (o.targets) return { text: `${def.name}：相手を選ぶ`, list: [['cancel', 'やめる', 'secondary']] };
        return { text: cardHint(card, o), list: [['use', '使う'], ['cancel', 'やめる', 'secondary']] };
    }
    const list = [];
    if (opt.bandTargets.length > 0 || opt.bandReason) list.push(['band', 'ハチマキ', 'secondary']);
    if (opt.evolveSlots.length > 0) {
        const to = opt.evolveSlots.length === 1 ? `<small>→${evolveName(opt.evolveSlots[0])}</small>` : '';
        list.push(['evolve', `${icon('up')}進化して終える${to}`, 'secondary']);
    }
    list.push(['end', '番を終える']);
    return { text: '', list };
}

function renderHand() {
    const hand = view.hand ?? [];
    const pr = view.prompt;
    const trimming = view.myAction && pr?.kind === 'trim';
    $('hand').innerHTML = hand.map(c => {
        const o = view.options?.cards[c.id];
        const usable = o && (o.usable || o.targets?.length > 0);
        const cls = [
            ui.card === c.id ? 'selected' : '',
            ui.picks.includes(c.id) && (trimming || ui.band) ? 'marked' : '',
            view.options && !ui.band && !usable ? 'idle' : '',
            !view.options && !trimming ? 'idle' : ''
        ];
        return cardButton(c, cls, `data-card="${c.id}" data-mk="hc-${c.id}"`);
    }).join('');
}

function cardButton(c, cls, attr) {
    const def = CARDS[c.key];
    return `<button type="button" class="card k-${def.kind} ${cls.filter(Boolean).join(' ')}" ${attr} aria-label="${def.name}">
        <span class="card-weather">${weatherMark(c.weather)}</span>${cardArt(c.key)}<span class="card-name">${def.name}</span>
    </button>`;
}

function renderChoose() {
    const el = $('choose');
    if (view.phase !== 'choose' || !view.offers) {
        el.hidden = true;
        return;
    }
    el.hidden = false;
    const me = view.players[view.you];
    el.innerHTML = `<div class="choose-box">
        <p class="choose-role"><span class="r-${me.role}">${icon(me.role)}</span>あなたは<b class="r-${me.role}">${ROLES[me.role].name}</b></p>
        <p class="choose-lead">${view.pick === 1 ? '相棒を 1 匹選ぶ' : '相棒を 2 匹選ぶ（先に選んだ方がバトル）'}</p>
        <div class="offers">${view.offers.map(id => {
            const d = POKEMON[id];
            const order = ui.choose.indexOf(id);
            const hp = view.mode === 'basic' ? d.hp : d.hpX;
            return `<button type="button" class="offer${order >= 0 ? ' selected' : ''}" data-offer="${id}">
                ${order >= 0 && view.pick > 1 ? `<span class="offer-order">${order === 0 ? 'バトル' : 'ベンチ'}</span>` : ''}
                ${monArt(id)}<span class="offer-name">${d.name}</span>
                <span class="offer-sub">Lv${d.level}・${ELEMENTS[d.element].name}・${TYPES[d.type]}</span>
                <span class="offer-hp">HP ${hp}</span>
                <span class="offer-move">わざ ${d.move.name} ${d.move.damage}${d.move.hits > 1 ? `×${d.move.hits}` : ''}</span>
                ${d.move.effect ? `<span class="offer-note">${effectText(d.move.effect)}</span>` : ''}
                ${d.move.again ? `<span class="offer-note">当たったあと、おてんきチェックが「${WEATHERS[d.move.again].name}」ならもう 1 回</span>` : ''}
                ${d.ability ? `<span class="offer-ability"><b>${ABILITIES[d.ability].name}</b>：${ABILITIES[d.ability].text}</span>` : ''}
            </button>`;
        }).join('')}</div>
        <div class="buttons">${view.myAction ? HINT_BUTTON : ''}${buttons([['choose', '決定', 'primary', ui.choose.length !== view.pick]])}</div>
    </div>`;
}

function toggleOffer(id) {
    if (ui.choose.includes(id)) ui.choose = ui.choose.filter(x => x !== id);
    else if (view.pick === 1) ui.choose = [id];
    else if (ui.choose.length < view.pick) ui.choose = [...ui.choose, id];
    music.play('select');
    render();
}

// ---------- ダイアログ ----------

function openDialog(id) {
    const dialog = $(id);
    if (dialog.open) return;
    controller?.pause();
    dialog.showModal();
}

function openDetail(seat) {
    const p = view.players[seat];
    $('detail-title').textContent = seat === view.you ? (currentUser() || 'あなた') : p.name;
    const role = p.role ? `<p class="detail-role r-${p.role}">${icon(p.role)}${ROLES[p.role].name}${p.alive ? '' : '（退場）'}</p>` : '<p class="muted">役割は分からない</p>';
    const mons = p.pokemon.map((m, i) => {
        const { d, move } = monLines(m);
        const lines = [
            `<b>${d.name}</b>　Lv${d.level}・${TYPES[d.type]}　HP ${m.fainted ? 'ひんし' : `${m.hp}/${m.maxHp}`}${p.pokemon.length > 1 ? `（${i === p.battle ? 'バトル' : 'ベンチ'}）` : ''}`,
            `わざ：${move}${d.move.effect ? `（${effectText(d.move.effect)}）` : ''}`,
            d.ability ? `特性 ${ABILITIES[d.ability].name}：${ABILITIES[d.ability].text}` : '',
            m.item ? `${CARDS[m.item].name}：${CARDS[m.item].text}` : '',
            m.status ? `${STATUSES[m.status].name}：${STATUSES[m.status].text}` : ''
        ].filter(Boolean);
        return `<div class="detail-mon">${monArt(m.id)}<div>${lines.map(l => `<p>${l}</p>`).join('')}</div></div>`;
    }).join('');
    $('detail-body').innerHTML = `${role}<p class="muted">手札 ${p.handCount} 枚</p>${mons}`;
    openDialog('detail-dialog');
}

function effectText(effect) {
    const [cond, status] = effect.includes(':') ? effect.split(':') : [null, effect];
    return `${cond ? `おてんきチェックが「${WEATHERS[cond].name}」なら` : ''}${STATUSES[status].name}にする`;
}

function openLog() {
    $('log-list').innerHTML = view.logs.map(l => `<li class="${l.kind ? `l-${l.kind}` : ''}">${escapeHtml(l.text)}</li>`).join('');
    openDialog('log-dialog');
    $('log-list').scrollTop = $('log-list').scrollHeight;
}

function showResult() {
    if (!view || view.phase !== 'end' || $('screen-game').hidden) return;
    const label = { gym: 'ジムリーダーとジムトレーナー', challenger: '挑戦者', rocket: 'ロケット団員' }[view.winnerSide];
    $('result-title').textContent = view.winners.includes(view.you) ? 'あなたの勝ち' : `${label}の勝ち`;
    $('result-list').innerHTML = view.players.map(p => `<li class="${view.winners.includes(p.id) ? 'win' : ''}">
        <span class="role-badge r-${p.role}">${icon(p.role)}</span><span class="res-name">${p.id === view.you ? escapeHtml(currentUser() || 'あなた') : escapeHtml(p.name)}</span>
        <span class="res-role">${ROLES[p.role].name}</span><span class="res-state">${view.winners.includes(p.id) ? '勝ち' : ''}</span>
    </li>`).join('');
    openDialog('result-dialog');
}

// ---------- 準備 ----------

function setup() {
    $('sprites').innerHTML = spritesMarkup();
    $('title-art').innerHTML = titleArt();
    $('home').innerHTML = icon('home');
    $('open-help').innerHTML = icon('help');
    $('open-log').innerHTML = icon('log');
    document.querySelectorAll('.close').forEach(b => { b.innerHTML = icon('close'); });
    $('help-content').innerHTML = helpMarkup();
    document.querySelectorAll('dialog').forEach(dialog => {
        dialog.addEventListener('click', e => {
            if ((e.target === dialog && dialog.id !== 'result-dialog') || e.target.closest('[data-close]')) dialog.close();
        });
        dialog.addEventListener('close', () => {
            if (![...document.querySelectorAll('dialog')].some(d => d.open)) controller?.resume();
        });
    });
    const segment = (id, apply) => $(id).addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        apply(b.dataset);
        store.save(SETTINGS_KEY, settings);
        renderTitle();
    });
    segment('player-count', d => { settings.count = Number(d.count); });
    segment('rule-mode', d => { settings.mode = d.mode; });
    segment('cpu-level', d => { settings.level = d.level; });
    $('start').addEventListener('click', () => startGame(newSetup()));
    $('resume').addEventListener('click', () => {
        const saved = loadSavedGame();
        if (saved) return startGame(saved);
        notifyBrokenSave();
        renderTitle();
    });
    $('open-help-title').addEventListener('click', () => openDialog('help-dialog'));
    $('open-help').addEventListener('click', () => openDialog('help-dialog'));
    $('open-log').addEventListener('click', openLog);
    $('home').addEventListener('click', goHome);
    $('screen-game').addEventListener('click', e => {
        if (!view) return;
        const actEl = e.target.closest('[data-act]');
        if (actEl) {
            if (actEl.dataset.act === 'result') showResult();
            else if (!tooSoon(e.detail, performance.now() - quietAt)) act(actEl.dataset.act);
            return;
        }
        const offer = e.target.closest('[data-offer]');
        if (offer) return toggleOffer(offer.dataset.offer);
        const card = e.target.closest('[data-card]');
        if (card) return selectCard(Number(card.dataset.card));
        const seat = e.target.closest('[data-seat]');
        if (seat) selectSeat(Number(seat.dataset.seat));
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

    // ページの拡大と長押しのメニューを止める
    preventZoom();
    document.addEventListener('contextmenu', e => {
        if (!e.target.closest('input, textarea')) e.preventDefault();
    });

    $('online-button').addEventListener('click', () => online.open());
    showScene('title');
    online.boot(); // 招待の URL（?room=）から入る、または前の部屋に戻る
    registerServiceWorker();
    // 確かめるときに使う
    window.__app = { get controller() { return controller; }, get view() { return view; }, get ui() { return ui; }, startGame, newSetup, showResult, openDetail, online };
}

setup();
