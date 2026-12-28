/**
 * 画面の進行：タイトル → ゲーム（手番ごとに公開の一覧）→ 結果
 * ゲームの状態はコントローラーのビューだけを見て描く（オンライン対戦のコントローラーに差し替えられるように）
 */

import { say, follow, resetAnnounce } from './announce.js';
import LocalGameController from './game-controller.js';
import { cardOf, WONDER_BY_KEY, COLOR_NAMES } from './cards.js';
import { producersOf, sellableOf, stagesOf, scienceOf } from './city.js';
import { res, coin, shield, vp, sci, costHtml, effectHtml, chainHtml, stageHtml, COLOR_HEX } from './card-text.js';
import { createSeed } from './random.js';
import { helpMarkup } from './help.js';
import { music } from './music.js';
import Game, { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { createSaveSlot, notifyBrokenSave, saveStartSettings, loadStartSettings, guardStart } from './safe-storage.js';
import { normalizeLevel } from './cpu-player.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { startFirstSteps } from './first-steps.js';
import firstSteps from './first-steps-data.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const $ = id => document.getElementById(id);
const KEYS = { settings: 'sevenwonders.settings.v1', save: 'sevenwonders.save.v1' };
const START_KEY = `${KEYS.settings}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5', 'CPU6'];
const REVEAL_AUTO_CLOSE_MS = 5000;
// 動き（普通の速さでの長さ。部品が速さの設定を掛ける）
const FLY_MS = 420;      // 選んだカードが自分の都市へ
const POP_MS = 280;      // 手札が配られる・入れ替わる
const STAGGER_MS = 50;   // 何枚も動くときの間
const COLOR_ORDER = ['brown', 'grey', 'blue', 'yellow', 'red', 'green', 'purple'];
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

let settings = { count: 4, sides: 'A', level: 'normal', ...store.load(KEYS.settings) };
settings.level = normalizeLevel(settings.level);
let scene = 'title';
let controller = null;
let view = null;
let seenSeq = 0;
let ui = { card: null, buildPay: 0, wonderPay: 0, key: null };
let revealTimer = null;
let resultPending = false;
let pendingMotion = null; // 公開のダイアログを閉じたあとに流す動き（ダイアログの下では見えないため）
let lastAction = null; // 自分が最後に選んだ手（効果音を選ぶ）
let lastReveal = [];   // 直前の公開の出来事（窓を開き直すときに使う）

const nameOf = seat => (seat === view.seat ? (currentUser() || 'あなた') : view.players[seat].name);
const wonderName = city => WONDER_BY_KEY[city.wonder].name;

// ---------- オンライン対戦（入口とロビーは netplay-lobby.js の画面） ----------

const online = new NetplayLobby({
    title: '世界の七不思議',
    game: 'seven-wonders',
    serverUrl: getServerUrl(),
    cpuStepDelayMs: 300,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    settings: [
        { key: 'sides', label: '不思議の面', options: [{ value: 'A', label: 'A面' }, { value: 'B', label: 'B面' }, { value: 'random', label: 'ランダム' }] },
        { key: 'cpuLevel', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }
    ],
    onStart: (next) => beginGame(next),
    onUpdate: () => onUpdate(),
    onError: (message) => onError(message),
    onExit: () => {
        controller = null;
        view = null;
        lastReveal = [];
        pendingMotion = null;
        Motion.cancelAll();
        clearTimeout(revealTimer);
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        showScene('title');
    }
});

// ---------- 画面の切り替え ----------

function showScene(name) {
    scene = name;
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
    if (name === 'title') renderTitle();
}

function renderTitle() {
    document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === settings.count)));
    document.querySelectorAll('#wonder-side button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.side === settings.sides)));
    document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === settings.level)));
    $('resume').hidden = !saveSlot.peek();
    $('start').className = $('resume').hidden ? 'primary' : 'secondary'; // 途中の対局があるときは「続きから」が主
    $('online-row').hidden = !online.available;
}

// タイトルの絵：ピラミッドと柱と、色とりどりのカード
function drawTitleArt() {
    const cards = COLOR_ORDER.map((c, i) => `<rect x="${18 + i * 30}" y="${96 - (i % 2) * 4}" width="24" height="32" rx="3" fill="${COLOR_HEX[c]}" stroke="#f3e2b3" stroke-width="1.5" transform="rotate(${(i - 3) * 4} ${30 + i * 30} 112)"/>`).join('');
    $('title-art').innerHTML = `
        <circle cx="186" cy="30" r="14" fill="#f1c75b" opacity=".9"/>
        <path d="M40 92 92 26 144 92Z" fill="#d9b26a" stroke="#6b4d1c" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M92 26 144 92H110Z" fill="#b88f47"/>
        <path d="M60 66h64M50 79h84M71 52h42M81 39h22" stroke="#8a6a2f" stroke-width="1.5"/>
        <g fill="#efe3c3" stroke="#6b4d1c" stroke-width="1.5"><rect x="156" y="52" width="58" height="6" rx="1"/><rect x="160" y="58" width="7" height="34"/><rect x="176" y="58" width="7" height="34"/><rect x="192" y="58" width="7" height="34"/><rect x="204" y="58" width="7" height="34"/><rect x="154" y="90" width="62" height="5" rx="1"/></g>
        ${cards}`;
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
    return { players, options: { seed: createSeed(), sides: settings.sides }, level: settings.level };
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
    clearTimeout(revealTimer);
    resultPending = false;
    resetAnnounce();
    pendingMotion = null;
    controller = next;
    view = controller.getView();
    // 続きから・つなぎ直しでは、手元の出来事の中の、最後の公開から後ろを覚える
    const from = view.events.findLastIndex(e => e.type === 'reveal');
    lastReveal = from < 0 ? [] : view.events.slice(from).filter(isRevealEvent);
    seenSeq = view.eventSeq;
    ui = { card: null, buildPay: 0, wonderPay: 0, key: null };
    showScene('game');
    render();
    // 最初の手札は、順に出る
    Motion.flipFrom(new Map(), $('hand'), '.hand-card[data-card]', 'card', { duration: POP_MS, stagger: STAGGER_MS, enter: 'pop' });
    if (view.phase === 'end') showResult();
    saveProgress();
}

function saveProgress() {
    if (!controller || controller.isOnline) return; // オンライン対戦はサーバーが持つ
    if (controller.game.isOver()) recordLocalResult();
    saveSlot.save(controller);
}

// ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
// 終わったあとの更新でも呼ばれるが、id がシードから決まるので、同じ対戦は1回しか数えない
function recordLocalResult() {
    const { game, humanSeat } = controller;
    if (humanSeat < 0) return;
    recordResult({
        game: GAME,
        id: `${GAME}-${game.options.seed}`,
        outcome: outcomeFromWinners(game.winners(), humanSeat, game.players.length)
    });
}

function goHome() {
    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    if (controller?.isOnline) return online.confirmLeave();
    controller?.stop();
    controller = null;
    lastReveal = [];
    pendingMotion = null;
    Motion.cancelAll();
    clearTimeout(revealTimer);
    showScene('title');
}

// ---------- 更新 ----------

function isRevealEvent(e) {
    return e.type === 'reveal' || e.type === 'discardBuild' || e.type === 'military';
}

function onUpdate() {
    if (!controller) return;
    // 描き直す前に、動きの出発点（手札の位置・選んだカード・コインと点）を測る
    const before = view && Motion.enabled() && !pendingMotion ? snapshot() : null;
    view = controller.getView();
    const fresh = view.events.filter(e => e.seq > seenSeq);
    seenSeq = view.eventSeq;
    const reveals = fresh.filter(isRevealEvent);
    if (fresh.some(e => e.type === 'end')) resultPending = true;
    playSound(fresh);
    if (reveals.length) showReveal(reveals);
    else if (resultPending && !$('reveal-dialog').open) Motion.afterIdle(showResult, 300);
    saveProgress();
    render();
    if (before) {
        const run = () => animateUpdate(before, fresh);
        if (reveals.length) pendingMotion = run;
        else run();
    }
}

// ---------- 動き ----------

function statsOf(v) {
    const me = v.players[v.seat];
    return { mine: [me.city.coins, me.shields, me.score.total].join(), seats: new Map(v.players.map(p => [p.id, [p.city.coins, p.shields].join()])) };
}

function snapshot() {
    const choice = view.myChoice;
    const el = choice ? document.querySelector(`#hand [data-card="${choice.card}"]`) : null;
    return {
        hand: Motion.captureRects($('hand'), '.hand-card[data-card]', 'card'),
        played: el ? { action: choice.action, rect: Motion.rectOf(el), html: el.outerHTML } : null,
        stats: statsOf(view)
    };
}

function runPendingMotion() {
    const run = pendingMotion;
    pendingMotion = null;
    run?.();
}

// 公開のあと：選んだカードは自分の都市へ飛び、手札は新しい札が順に出る。変わったコインと点は弾む
function animateUpdate(before, fresh) {
    if (!view) return;
    let settle = 0;
    if (before.played && fresh.some(e => e.type === 'reveal')) {
        const target = { build: '#my-city .counts', wonder: '#my-city .stages', discard: '#my-city .city-head' }[before.played.action];
        const to = target && document.querySelector(target);
        if (to) {
            Motion.fly(before.played.rect, to, { content: before.played.html, duration: FLY_MS });
            Motion.pulse(to, { delay: FLY_MS, scale: 1.12, duration: 320 });
            settle = FLY_MS;
        }
    }
    Motion.flipFrom(before.hand, $('hand'), '.hand-card[data-card]', 'card', { duration: POP_MS, stagger: STAGGER_MS, enter: 'pop' });
    const now = statsOf(view);
    if (now.mine !== before.stats.mine) Motion.pulse(document.querySelector('#my-city .city-stats'), { delay: settle, scale: 1.2, duration: 360 });
    now.seats.forEach((value, seat) => {
        if (seat === view.seat || value === before.stats.seats.get(seat)) return;
        Motion.pulse(document.querySelector(`#neighbors [data-seat="${seat}"] .nb-stats`), { delay: settle, scale: 1.2, duration: 360 });
    });
}

// 新しい出来事から効果音を1つ鳴らす。自分の手はその音、全員の手が開いて次を選べるようになったら turn、終わりは勝ち負け
function playSound(fresh) {
    if (fresh.length === 0) return;
    if (fresh.some(e => e.type === 'end')) {
        const first = view.ranking.filter(r => r.rank === 1).map(r => r.seat);
        return music.play(first.includes(view.seat) ? 'win' : 'lose');
    }
    if (fresh.some(e => e.type === 'age')) return music.play('shuffle');
    const mine = fresh.find(e => (e.type === 'chosen' || e.type === 'discardBuild') && e.seat === view.seat);
    if (mine?.type === 'discardBuild') return music.play('place');
    if (mine) return music.play(lastAction === 'discard' ? 'gain' : 'place');
    if (fresh.some(e => e.type === 'reveal')) music.play(view.handOptions ? 'turn' : 'notify');
}

function onError(message) {
    music.play('error');
    say(message);
    $('action').querySelector('.prompt-text')?.replaceChildren(document.createTextNode(message));
}

const choosing = () => !!view?.handOptions;

// ---------- 操作 ----------

function optionOf(card) {
    return view.handOptions?.find(o => o.card === card) ?? null;
}

function selectCard(card) {
    if (!choosing()) return;
    ui.card = ui.card === card ? null : card;
    music.play(ui.card === null ? 'cancel' : 'select');
    ui.buildPay = 0;
    ui.wonderPay = 0;
    render();
}

function play(action) {
    const option = optionOf(ui.card);
    if (!option) return;
    let command;
    if (action === 'discard') command = { type: 'play', card: ui.card, action: 'discard' };
    else if (action === 'wonder') command = { type: 'play', card: ui.card, action: 'wonder', pay: option.wonder[ui.wonderPay] };
    else {
        const b = option.build;
        const choices = buildChoices(b);
        const choice = choices[ui.buildPay];
        command = { type: 'play', card: ui.card, action: 'build', pay: choice.pay, free: choice.free };
    }
    ui.card = null;
    lastAction = action;
    controller.send(command);
}

// 建てるときの払い方の候補（連鎖なら無料、オリンピアの無料の建設も候補に入れる）
function buildChoices(build) {
    if (!build) return [];
    if (build.free === 'chain') return [{ pay: { left: 0, right: 0 }, free: 'chain', label: '連鎖で無料' }];
    const list = build.options.map(pay => ({ pay, free: null, label: payLabel(pay) }));
    if (build.olympia) list.push({ pay: { left: 0, right: 0 }, free: 'olympia', label: 'ゼウス像で無料' });
    return list;
}

// ---------- ヒント ----------

const samePay = (a, b) => a.left === b.left && a.right === b.right;

// おすすめの手を、カード・払い方を選んだ状態にして、押すボタンに印を付ける（画面だけ。記録には入れない）
function showHint() {
    const command = choosing() ? controller?.hint() : null;
    if (command?.type !== 'play') return;
    const option = optionOf(command.card);
    if (!option) return;
    ui.card = command.card;
    ui.hint = command;
    ui.buildPay = command.action === 'build' ? Math.max(0, buildChoices(option.build).findIndex(c => c.free === (command.free ?? null) && samePay(c.pay, command.pay))) : 0;
    ui.wonderPay = command.action === 'wonder' ? Math.max(0, option.wonder.findIndex(p => samePay(p, command.pay))) : 0;
    render();
}

function markHint() {
    $('hint').hidden = Boolean(controller?.isOnline); // ヒントはローカル対戦だけ
    $('hint').disabled = !choosing();
    const h = ui.hint;
    if (!h || !choosing()) return;
    document.querySelector(`#hand [data-card="${h.card}"]`)?.classList.add('recommended');
    if (ui.card === h.card) document.querySelector(`#action [data-act="${h.action}"]`)?.classList.add('recommended');
}

const payLabel = pay => (pay.left + pay.right === 0 ? '払わない' : [pay.left ? `左に${pay.left}` : '', pay.right ? `右に${pay.right}` : ''].filter(Boolean).join('・'));

// ---------- 描画 ----------

function render() {
    if (!view) return;
    const key = `${view.age}:${view.turn}:${view.phase}`;
    if (ui.key !== key) ui = { card: null, buildPay: 0, wonderPay: 0, key };
    const dir = view.direction === 'left' ? '左へ' : '右へ';
    $('age-info').innerHTML = view.phase === 'end' ? '<b>ゲーム終了</b>'
        : `<b>第${view.age}時代</b><span>${Math.min(view.turn, 6)}/6</span><span class="dir">${view.direction === 'left' ? '◀' : '▶'} ${dir}<span class="dir-verb">渡す</span></span>`;
    renderNeighbors();
    renderMyCity();
    renderHand();
    renderAction();
    markHint();
    // ほかの人が出したカードは、公開の窓の中身として読まれる。番の知らせは、窓が閉じてから読む
    follow('turn', view.handOptions ? 'あなたの番です。使うカードを選んでください' : view.phase === 'discardBuild' && view.discardPile ? '捨て札から無料で建てられます' : '', `${view.age}:${view.turn}:${view.phase}`);
    if (view.phase === 'discardBuild' && view.discardPile && !$('discard-dialog').open) openDiscard();
}

function producerHtml(producers) {
    return producers.map(options => (options.length > 3 ? `<span class="res-any">${options.length === 4 ? '原' : '加'}</span>` : options.map(res).join('<span class="or">/</span>'))).join('');
}

function renderNeighbors() {
    const me = view.players[view.seat];
    const side = (seat, label) => {
        const p = view.players[seat];
        const c = p.city;
        const ready = p.ready ? '<span class="ready" title="選び終えた">✓</span>' : '';
        return `<button class="neighbor" data-seat="${seat}">
            <div class="nb-head"><span class="nb-side">${label}</span><span class="nb-name">${escapeHtml(p.name)}</span>${ready}</div>
            <div class="nb-res">${producerHtml(sellableOf(c))}</div>
            <div class="nb-stats">${coin(c.coins)}${shield(1)}<b>${p.shields}</b><span class="stage-count">段階 ${c.stages}/${p.stagesTotal}</span></div>
        </button>`;
    };
    $('neighbors').innerHTML = side(me.left, '◀ 左') + side(me.right, '右 ▶');
}

function renderMyCity() {
    const me = view.players[view.seat];
    const c = me.city;
    const stages = stagesOf(c).map((s, i) => `<span class="stage${i < c.stages ? ' done' : ''}${i === c.stages ? ' next' : ''}" title="${i + 1}段目">${i < c.stages ? '✓' : [...s.cost].map(res).join('')}</span>`).join('');
    const counts = COLOR_ORDER.map(color => [color, c.built.filter(id => cardOf(id).color === color).length]).filter(([, k]) => k > 0)
        .map(([color, k]) => `<span class="count-chip" style="--c:${COLOR_HEX[color]}" title="${COLOR_NAMES[color]}">${k}</span>`).join('');
    const s = scienceOf(c);
    const science = s.counts.some(Boolean) || s.wild ? `<span class="sci-counts">${['c', 'g', 't'].map((k, i) => s.counts[i] ? `${sci(k)}${s.counts[i]}` : '').join('')}${s.wild ? sci('any') + s.wild : ''}</span>` : '';
    $('my-city').innerHTML = `
        <button class="city-head" data-seat="${view.seat}">
            <span class="wonder-name">${wonderName(c)}<small>${c.side}面</small></span>
            <span class="city-stats">${coin(c.coins)}${shield(1)}<b>${me.shields}</b>${vp(me.score.total)}</span>
        </button>
        <div class="stages">${stages}</div>
        <div class="city-rows">
            <div class="city-row"><span class="label">生産</span><span class="prod">${producerHtml(producersOf(c))}</span></div>
            <div class="city-row"><span class="label">建物</span><span class="counts">${counts || '<span class="muted">なし</span>'}</span>${science}</div>
        </div>`;
}

// 建てられない理由（buildOptions・wonderOptions が null の理由）
const BUILD_NO = { same: '建設済み', resource: '資源不足', coin: 'コイン不足' };
const WONDER_NO = { resource: '資源が足りない', coin: 'コインが足りない' };

function renderHand() {
    const hand = view.hand ?? [];
    const can = choosing();
    $('hand').innerHTML = hand.map(id => {
        const c = cardOf(id);
        const o = optionOf(id);
        let status = '';
        if (can) {
            const b = o?.build;
            if (!b) status = `<span class="st st-no">${BUILD_NO[o?.buildNo] ?? '建てられない'}</span>`;
            else if (b.free === 'chain') status = '<span class="st st-free">連鎖で無料</span>';
            else if (b.options[0]) {
                const p = b.options[0];
                const total = p.left + p.right + c.coins;
                status = total ? `<span class="st">払う ${total}</span>` : '<span class="st st-free">建てられる</span>';
            } else status = '<span class="st st-free">ゼウス像で無料</span>';
        }
        const chosen = view.myChoice?.card === id;
        const cls = ['hand-card', ui.card === id ? 'selected' : '', can && !o?.build ? 'cannot' : '', chosen ? 'chosen' : '', can ? '' : 'idle'].join(' ');
        return `<button class="${cls}" data-card="${id}" style="--c:${COLOR_HEX[c.color]}">
            <span class="hc-top"><span class="hc-name">${c.name}</span><span class="hc-cost">${costHtml(c)}</span></span>
            <span class="hc-bottom"><span class="hc-effect">${effectHtml(c)}</span>${status}</span>
        </button>`;
    }).join('');
}

// 案内の行。直前の公開があれば、右に開き直すボタンを置く
function promptHtml(text) {
    const reveal = lastReveal.length ? '<button type="button" class="link last-reveal" data-act="last-reveal">直前の公開</button>' : '';
    return `<div class="prompt"><span class="prompt-text">${text}</span>${reveal}</div>`;
}

function renderAction() {
    const el = $('action');
    if (view.phase === 'end') {
        el.innerHTML = `${promptHtml('ゲーム終了')}<button class="primary" data-act="result">結果</button>`;
        return;
    }
    // 捨て札から選ぶ窓は、戻る操作（Esc など）で閉じることがある。開き直せないと進めなくなる
    if (view.phase === 'discardBuild' && view.discardPile) {
        el.innerHTML = `${promptHtml('捨て札から無料で建てられます')}<button class="primary" data-act="discard-pile">捨て札から選ぶ</button>`;
        return;
    }
    if (!choosing()) {
        const waiting = view.players.filter(p => p.waiting && !p.ready && p.id !== view.seat).map(p => escapeHtml(p.name));
        const mine = view.myChoice ? `「${cardOf(view.myChoice.card).name}」を${{ build: '建てる', wonder: '段階に使う', discard: '捨てる' }[view.myChoice.action]}` : '';
        const text = view.phase === 'discardBuild' ? `${escapeHtml(nameOf(view.players.find(p => p.waiting).id))}が捨て札から選んでいます`
            : mine ? `${mine}。${waiting.length ? `${waiting.join('・')}を待っています` : ''}` : 'ほかの人を待っています';
        el.innerHTML = promptHtml(text);
        return;
    }
    if (ui.card === null) {
        el.innerHTML = promptHtml('使うカードを選ぶ');
        return;
    }
    const c = cardOf(ui.card);
    const o = optionOf(ui.card);
    const choices = buildChoices(o.build);
    const me = view.players[view.seat].city;
    const stage = stagesOf(me)[me.stages];
    const payRow = (list, selected, kind) => (list.length > 1
        ? `<div class="pay-row"><span class="label">${kind === 'build' ? '建てる' : '段階'}の払い方</span>${list.map((x, i) => `<button class="chip${i === selected ? ' on' : ''}" data-pay="${kind}:${i}">${x.label ?? payLabel(x)}</button>`).join('')}</div>` : '');
    const chain = chainHtml(c);
    el.innerHTML = `
        <div class="sel-info"><b style="--c:${COLOR_HEX[c.color]}">${c.name}</b>${chain ? `<span class="muted">（${chain}から連鎖）</span>` : ''}</div>
        ${payRow(choices, ui.buildPay, 'build')}
        ${payRow(o.wonder ?? [], ui.wonderPay, 'wonder')}
        <div class="act-buttons">
            <button class="primary" data-act="build" ${o.build ? '' : 'disabled'}>建てる<small>${choices[ui.buildPay] ? payLabel(choices[ui.buildPay].pay) : o.buildNo === 'same' ? '同じ建物がある' : BUILD_NO[o.buildNo] ?? ''}</small></button>
            <button class="secondary wonder-btn" data-act="wonder" ${o.wonder ? '' : 'disabled'}>段階${stage ? ` ${me.stages + 1}` : ''}<small>${stage ? stageText(stage, o.wonder?.[ui.wonderPay], o.wonderNo) : '完成'}</small></button>
            <button class="tertiary" data-act="discard">捨てる<small>+3コイン</small></button>
        </div>`;
}

// 段階のボタンの補足：払い方か、建てられない理由
function stageText(stage, pay, reason) {
    return pay ? payLabel(pay) : WONDER_NO[reason] ?? '建てられない';
}

// ---------- ダイアログ ----------

function openDialog(id) {
    const dialog = $(id);
    if (dialog.open) return;
    controller?.pause();
    dialog.showModal();
}

function setupDialogs() {
    // 公開の窓に触ったら（読んでいる・スクロールした）、自動では閉じない
    ['pointerdown', 'wheel', 'keydown', 'scroll'].forEach(type => {
        $('reveal-dialog').addEventListener(type, () => clearTimeout(revealTimer), { capture: true, passive: true });
    });
    document.querySelectorAll('dialog').forEach(dialog => {
        dialog.addEventListener('click', e => {
            if (dialog.id === 'discard-dialog') return;
            if (e.target === dialog || e.target.closest('[data-close]')) dialog.close();
        });
        dialog.addEventListener('close', () => {
            if (dialog.id === 'reveal-dialog') {
                clearTimeout(revealTimer);
                runPendingMotion();
                if (resultPending) Motion.afterIdle(showResult, 200);
            }
            if (![...document.querySelectorAll('dialog')].some(d => d.open)) controller?.resume();
        });
    });
    $('help-content').innerHTML = helpMarkup();
}

// 公開を窓に出して、少ししたら閉じる。開いている間に次の公開が届いたら、足して出す
function showReveal(fresh) {
    const keep = $('reveal-dialog').open || !fresh.some(e => e.type === 'reveal');
    lastReveal = [...(keep ? lastReveal : []), ...fresh];
    openReveal(lastReveal);
    clearTimeout(revealTimer);
    const hasMilitary = lastReveal.some(e => e.type === 'military');
    revealTimer = setTimeout(() => $('reveal-dialog').close(), hasMilitary ? REVEAL_AUTO_CLOSE_MS + 3000 : REVEAL_AUTO_CLOSE_MS);
}

// 公開：各人が何をしたか（自分を先に、そのあと席の順）
function openReveal(events) {
    const order = view.players.map((_, i) => (view.seat + i) % view.players.length);
    const sections = events.map(e => {
        if (e.type === 'reveal') {
            const rows = order.filter(s => e.choices.some(c => c.seat === s)).map(s => {
                const ch = e.choices.find(c => c.seat === s);
                const card = cardOf(ch.card);
                const what = ch.action === 'discard' ? '<span class="act act-discard">捨てた</span>'
                    : ch.action === 'wonder' ? '<span class="act act-wonder">段階</span>'
                        : `<span class="card-chip" style="--c:${COLOR_HEX[card.color]}">${card.name}</span>`;
                const pays = [ch.pay?.left ? `左に${coin(ch.pay.left)}` : '', ch.pay?.right ? `右に${coin(ch.pay.right)}` : '', ch.free === 'chain' ? '連鎖' : '', ch.free === 'olympia' ? 'ゼウス像' : ''].filter(Boolean).join(' ');
                return `<div class="rv-row${s === view.seat ? ' me' : ''}"><span class="rv-name">${escapeHtml(nameOf(s))}</span>${what}<span class="rv-pay">${pays}</span>${e.income[s] ? `<span class="rv-income">+${coin(e.income[s])}</span>` : ''}</div>`;
            }).join('');
            return `<div class="rv-section"><h3>第${e.age}時代 ${e.turn > 6 ? '7枚目' : `${e.turn}手目`}</h3>${rows}</div>`;
        }
        if (e.type === 'discardBuild') {
            return `<div class="rv-section"><div class="rv-row"><span class="rv-name">${escapeHtml(nameOf(e.seat))}</span>${e.card ? `捨て札から<span class="card-chip" style="--c:${COLOR_HEX[cardOf(e.card).color]}">${cardOf(e.card).name}</span>を建てた` : '捨て札から建てなかった'}</div></div>`;
        }
        // 軍事
        const rows = order.map(s => {
            const r = e.results[s];
            const text = r.map((x, i) => `${i === 0 ? '左' : '右'} ${x.result === 'win' ? `<b class="win">勝ち +${x.points}</b>` : x.result === 'lose' ? '<b class="lose">負け -1</b>' : '引き分け'}`).join('　');
            return `<div class="rv-row${s === view.seat ? ' me' : ''}"><span class="rv-name">${escapeHtml(nameOf(s))}</span><span>${text}</span></div>`;
        }).join('');
        return `<div class="rv-section"><h3>第${e.age}時代の軍事</h3>${rows}</div>`;
    }).join('');
    $('reveal-title').textContent = events.some(e => e.type === 'military') ? '公開と軍事' : '公開';
    $('reveal-body').innerHTML = sections;
    openDialog('reveal-dialog');
}

function cityHtml(seat) {
    const p = view.players[seat];
    const c = p.city;
    const groups = COLOR_ORDER.map(color => {
        const cards = c.built.filter(id => cardOf(id).color === color);
        if (!cards.length) return '';
        return `<div class="cg"><span class="cg-label" style="--c:${COLOR_HEX[color]}">${COLOR_NAMES[color]}</span>${cards.map(id => `<span class="cg-card">${cardOf(id).name}<span class="cg-effect">${effectHtml(cardOf(id))}</span></span>`).join('')}</div>`;
    }).join('');
    const stages = stagesOf(c).map((s, i) => `<div class="cs-stage${i < c.stages ? ' done' : ''}"><span>${i + 1}</span><span class="cs-cost">${[...s.cost].map(res).join('')}</span><span class="cs-effect">${stageHtml(s)}</span></div>`).join('');
    return `<section class="city-card${seat === view.seat ? ' me' : ''}">
        <div class="cc-head"><b>${escapeHtml(nameOf(seat))}</b><span class="muted">${wonderName(c)}（${c.side}面）</span></div>
        <div class="cc-stats">${coin(c.coins)}${shield(1)}<b>${p.shields}</b><span>軍事 ${c.tokens.reduce((a, b) => a + b, 0) - c.defeats}（負け${c.defeats}）</span>${vp(p.score.total)}<span class="muted">今の点</span></div>
        <div class="cc-stages">${stages}</div>
        <div class="cc-prod"><span class="label">売れる資源</span>${producerHtml(sellableOf(c))}</div>
        ${groups || '<p class="muted">建物なし</p>'}
    </section>`;
}

function openCities(seat = null) {
    if (!view) return;
    const order = view.players.map((_, i) => (view.seat + i) % view.players.length);
    $('cities-title').textContent = seat === null ? '全員の都市' : `${nameOf(seat)}の都市`;
    $('cities-body').innerHTML = (seat === null ? order : [seat]).map(cityHtml).join('');
    openDialog('cities-dialog');
}

function openDiscard() {
    $('discard-body').innerHTML = view.discardPile.map(id => {
        const c = cardOf(id);
        const ok = view.discardBuildable.includes(id);
        return `<button class="hand-card${ok ? '' : ' cannot'}" data-discard="${id}" ${ok ? '' : 'disabled'} style="--c:${COLOR_HEX[c.color]}">
            <span class="hc-top"><span class="hc-name">${c.name}</span></span><span class="hc-bottom"><span class="hc-effect">${effectHtml(c)}</span></span></button>`;
    }).join('');
    openDialog('discard-dialog');
}

function showResult() {
    if (!view?.scores || scene !== 'game') return;
    resultPending = false;
    // 合計は名前のすぐ右に（狭い画面で、右へはみ出して隠れないように）
    const cats = [['total', '合計'], ['military', '軍事'], ['treasury', 'お金'], ['wonder', '不思議'], ['civilian', '市民'], ['science', '科学'], ['commercial', '商業'], ['guilds', 'ギルド']];
    const winners = view.ranking.filter(r => r.rank === 1).map(r => r.seat);
    $('result-title').textContent = winners.length === 1 && winners[0] === view.seat ? 'あなたの勝ち' : `${winners.map(nameOf).join('と')}の勝ち`;
    $('result-head').innerHTML = `<th></th>${cats.map(([, l]) => `<th>${l}</th>`).join('')}`;
    $('result-body').innerHTML = view.ranking.map(r => {
        const s = view.scores[r.seat];
        // 同点の人がいれば、順位を分けるコインの枚数を添える
        const tied = view.ranking.some(other => other.seat !== r.seat && other.total === r.total);
        const coins = tied ? `<small class="tie-coins">コイン${r.coins}</small>` : '';
        return `<tr class="${r.seat === view.seat ? 'me' : ''}"><th>${r.rank}. ${escapeHtml(nameOf(r.seat))}${coins}</th>${cats.map(([k]) => `<td class="${k === 'total' ? 'total' : ''}">${s[k]}</td>`).join('')}</tr>`;
    }).join('');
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
    segment('wonder-side', d => { settings.sides = d.side; });
    segment('cpu-level', d => { settings.level = d.level; });
    guardStart($('start'), saveSlot.peek, () => startGame(newSetup()));
    $('resume').addEventListener('click', () => {
        const saved = saveSlot.load();
        if (saved) return startGame(saved);
        notifyBrokenSave();
        renderTitle();
    });
    $('open-help-title').addEventListener('click', () => openDialog('help-dialog'));
    $('open-help').addEventListener('click', () => openDialog('help-dialog'));
    $('hint').addEventListener('click', showHint);
    $('open-cities').addEventListener('click', () => openCities());
    $('home').addEventListener('click', goHome);
    $('neighbors').addEventListener('click', e => {
        const b = e.target.closest('[data-seat]');
        if (b) openCities(Number(b.dataset.seat));
    });
    $('my-city').addEventListener('click', e => {
        if (e.target.closest('[data-seat]')) openCities(view.seat);
    });
    $('hand').addEventListener('click', e => {
        const b = e.target.closest('[data-card]');
        if (b) selectCard(b.dataset.card);
    });
    $('action').addEventListener('click', e => {
        const pay = e.target.closest('[data-pay]');
        if (pay) {
            const [kind, i] = pay.dataset.pay.split(':');
            if (kind === 'build') ui.buildPay = Number(i);
            else ui.wonderPay = Number(i);
            render();
            return;
        }
        const act = e.target.closest('[data-act]');
        if (!act) return;
        if (act.dataset.act === 'result') showResult();
        else if (act.dataset.act === 'discard-pile') openDiscard();
        else if (act.dataset.act === 'last-reveal') {
            clearTimeout(revealTimer);
            openReveal(lastReveal);
        }
        else play(act.dataset.act);
    });
    $('discard-body').addEventListener('click', e => {
        const b = e.target.closest('[data-discard]');
        if (!b) return;
        $('discard-dialog').close();
        controller.send({ type: 'discardBuild', card: b.dataset.discard });
    });
    $('discard-skip').addEventListener('click', () => {
        $('discard-dialog').close();
        controller.send({ type: 'discardBuild', card: null });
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
    $('online').addEventListener('click', () => online.open());

    // ページの拡大を止める
    preventZoom();
    document.addEventListener('contextmenu', e => {
        if (!e.target.closest('input, textarea')) e.preventDefault();
    });

    showScene('title');
    registerServiceWorker();
    // 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
    online.boot();
    // 確かめるときに使う
    window.__app = { get controller() { return controller; }, get view() { return view; }, get ui() { return ui; }, online, startGame, selectCard, play };
}

setup();
// はじめての1局だけ、押す所を案内する
startFirstSteps(firstSteps, () => controller);
