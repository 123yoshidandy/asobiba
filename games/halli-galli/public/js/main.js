/**
 * 画面（タイトル・プレイ中・結果）と入力
 * 画面はビューだけを見て描く。操作はコントローラーの send() に送る（ローカル・オンライン・リプレイで同じ形）
 * 時計：ローカルはコントローラーの now()、オンラインはサーバーの時刻から始まりの時刻を引いたもの
 */

import LocalGameController, { ReplayController } from './game-controller.js';
import { fiveFruits, FRUIT_NAMES, MAX_PLAYERS, FIELD_PILES, normalizeLevel } from './game.js';
import { renderHelpPictures } from './help-pictures.js';
import { cardDefs, cardSvg, backSvg, bellSvg, cardLabel } from './card-art.js';
import * as storage from './storage.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { notifyBrokenSave, guardStart } from './safe-storage.js';

const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
const humanName = () => currentUser() || 'あなた';
const LEVELS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];
const SPEED_OPTIONS = [{ value: 'slow', label: 'ゆっくり' }, { value: 'normal', label: 'ふつう' }, { value: 'fast', label: 'はやい' }];
const RESULT_DELAY_MS = 1200;
const CLOCK_MS = 100;
const TOAST_MS = 1800;
const BANNER_MS = 1300;
const WIN_BANNER_MS = 5000; // 当たりの帯は次の札がめくれるまで出す（めくれないときの上限）
const FOUL_MS = 1300;   // お手つきを、持ち札の札に出しておく時間
const FLY_MS = 480;
const REPLAY_SPEEDS = [1, 2, 4];
// オンライン：期限（自動でめくる時刻など）にサーバーへ確かめさせる ping の間隔
const PING_MIN_MS = 120;
const PING_MAX_MS = 1000;
const PING_FIVE_MS = 250;   // 5つが見えている間（CPU のベルを早く映す）

const $ = selector => document.querySelector(selector);
const reducedMotion = () => !Motion.enabled();

// 動きの速さを、CSS（--motion-scale・data-motion）に伝える
const paintMotion = () => {
    document.documentElement.style.setProperty('--motion-scale', Motion.speedScale());
    document.documentElement.dataset.motion = Motion.enabled() ? 'normal' : 'off';
};
paintMotion();
Motion.onSpeedChange(paintMotion);

const app = {
    scene: 'title',
    controller: null,
    view: null,
    pendingRing: false,     // ベルを送って、返事を待っている
    lastEventId: null,      // 演出と音を出したできごとの番号
    resultShown: false,
    fouls: [],              // 札に出しているお手つき（{ seat, until }）
    cancelResult: null,     // 結果を出す待ちの取り消し（再戦などで古い対戦の結果が出ないようにする）
    settings: (s => ({ ...s, level: normalizeLevel(s.level) }))({ mode: 'practice', cpus: 2, level: 'normal', speed: 'normal', hint: true, ...storage.load('settings', {}) }),
    clockTimer: null,
    pingTimer: null,
    toastTimer: null,
    bannerTimer: null,
    bannerUntilFlip: false  // 当たりの帯を出していて、次の札がめくれたら消す
};

const seconds = ms => `${(ms / 1000).toFixed(2)}秒`;

const escapeHtml = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

// ===== 画面の切り替え =====

function showScene(scene) {
    app.scene = scene;
    $('#screen-title').hidden = scene !== 'title';
    $('#screen-game').hidden = scene !== 'game';
    clearInterval(app.clockTimer);
    app.clockTimer = null;
    if (scene === 'title') {
        schedulePing(null);
        renderTitle();
    } else {
        app.clockTimer = setInterval(tickClock, CLOCK_MS);
    }
}

function renderTitle() {
    const { mode, cpus, level, speed } = app.settings;
    const mark = (selector, attr, value) => document.querySelectorAll(`${selector} button`).forEach(button => {
        const on = button.dataset[attr] === String(value);
        button.classList.toggle('on', on);
        button.setAttribute('aria-checked', String(on));
    });
    mark('#mode-select', 'mode', mode);
    mark('#cpu-count', 'count', cpus);
    mark('#level-select', 'level', level);
    mark('#speed-select', 'speed', speed);
    $('#resume').hidden = !LocalGameController.peekSaved();
    $('#start').className = $('#resume').hidden ? 'primary' : 'secondary'; // 途中の対局があるときは「続きから」が主
    $('#online-row').hidden = !online.available;
}

function newSetup() {
    const { mode, cpus, level, speed } = app.settings;
    const players = [{ name: humanName(), isCPU: false }];
    for (let i = 0; i < Math.min(cpus, MAX_PLAYERS - 1); i++) players.push({ name: CPU_NAMES[i], isCPU: true });
    return { mode, players, level, speed };
}

function startGame(setup) {
    beginGame(new LocalGameController(setup, { onUpdate: () => update(), onError: (message) => onGameError(message) }));
}

// ローカル・オンライン・リプレイで同じ：前の対戦の表示を消して、コントローラーのビューを描く
function beginGame(controller) {
    app.cancelResult?.();
    app.cancelResult = null;
    if (app.controller && app.controller !== controller) app.controller.stop();
    app.controller = controller;
    app.view = null;
    app.pendingRing = false;
    app.lastEventId = null;
    app.resultShown = false;
    app.fouls = [];
    hideToast();
    hideBanner();
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    showScene('game');
    update();
    resumeLocal();
}

// 時計を動かす。ローカルの対戦は「3・2・1」と数えてから（別のタブを見ている間は止めておく）
function resumeLocal() {
    const controller = app.controller;
    if (!controller) return;
    if (document.hidden) controller.pause();
    else if (controller.countIn) controller.countIn(paintReady);
    else controller.resume();
}

function paintReady(left) {
    $('#ready').textContent = left || '';
    $('#ready').hidden = !left;
}

function goHome() {
    app.cancelResult?.();
    app.cancelResult = null;
    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    if (app.controller?.isOnline) return online.confirmLeave();
    app.controller?.stop();
    app.controller = null;
    app.view = null;
    hideToast();
    hideBanner();
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    showScene('title');
}

// ===== オンライン対戦（入口とロビーは netplay-lobby.js の画面） =====

const online = new NetplayLobby({
    title: 'ハリガリ',
    game: GAME,
    serverUrl: getServerUrl(),
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    settings: [
        { key: 'level', label: 'CPU の強さ', options: LEVELS },
        { key: 'speed', label: 'めくる速さ', options: SPEED_OPTIONS }
    ],
    onStart: (controller) => beginGame(controller),
    onUpdate: () => update(),
    onError: (message) => onGameError(message),
    onExit: () => {
        app.controller = null;
        app.view = null;
        app.cancelResult?.();
        app.cancelResult = null;
        hideToast();
        hideBanner();
        for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
        showScene('title');
    }
});
app.online = online;

// オンラインの対戦中は、自動でめくる時刻・CPU のベルをサーバーに確かめさせるため ping を送る
// 次に起きる時刻（めくる時刻はビューにある）に合わせ、5つが見えている間は短い間隔で送る
function schedulePing(view) {
    clearTimeout(app.pingTimer);
    app.pingTimer = null;
    if (!view || !app.controller?.isOnline || view.phase !== 'play' || !view.startedAt) return;
    const net = app.controller.net;
    const now = net.serverNow() - view.startedAt;
    const wakes = [now + PING_MAX_MS];
    if (view.nextFlipAt !== null) wakes.push(view.nextFlipAt + 30);
    if (fiveFruits(view.piles.map(pile => pile.top)).length > 0) wakes.push(now + PING_FIVE_MS);
    const delay = Math.min(PING_MAX_MS, Math.max(PING_MIN_MS, Math.min(...wakes) - now));
    app.pingTimer = setTimeout(() => {
        app.controller?.net?.ping();
        schedulePing(app.view);
    }, delay);
}

// ===== 山札の残り =====

// 山札の残り（めくるたびに減る）
function tickClock() {
    const view = app.view;
    if (!view) return;
    $('#clock').textContent = view.stockCount > 0 ? `残り ${view.stockCount}枚` : '最後のカード';
    $('#clock').classList.toggle('low', view.stockCount <= 6 && view.phase === 'play');
    paintBellLock(view);
}

// お手つきのあとの、鳴らせない間はベルを暗くする（押すと理由が出るように、disabled にはしない）
function paintBellLock(view) {
    const controller = app.controller;
    let locked = false;
    if (controller && !controller.isReplay && view.phase === 'play' && view.viewer !== null) {
        const now = controller.isOnline ? controller.net.serverNow() - view.startedAt : controller.now();
        locked = now < view.players[view.viewer].lockUntil;
    }
    $('#bell').classList.toggle('locked', locked);
}

// ===== 描画 =====

function update() {
    if (!app.controller) return;
    const view = app.controller.getView();
    if (!view) return;
    const previous = app.view;
    const before = measureTable();
    const lastId = view.events.length ? view.events[view.events.length - 1].id : 0;
    const fresh = app.lastEventId === null ? [] : view.events.filter(event => event.id > app.lastEventId);
    app.lastEventId = Math.max(app.lastEventId ?? 0, lastId);
    if (!previous || view.commandCount !== previous.commandCount || fresh.length) app.pendingRing = false;

    app.view = view;
    render(view, previous, fresh);
    animate(fresh, before, view);
    if (previous) playSounds(fresh, view);
    schedulePing(view);

    if (view.phase === 'end' && !app.resultShown) {
        app.resultShown = true;
        onFinished(view);
        // 取り消しを覚えておく。再戦・ホーム移動などで古い対戦の結果が出ないようにする
        const controller = app.controller;
        app.cancelResult?.();
        app.cancelResult = Motion.afterIdle(() => {
            app.cancelResult = null;
            if (app.controller !== controller || app.view?.phase !== 'end') return;
            showResult();
        }, previous ? RESULT_DELAY_MS : 0);
    }
}

const isLocal = () => !app.controller?.isOnline && !app.controller?.isReplay;
const hintOn = view => isLocal() && view.mode === 'practice' && app.settings.hint;

function render(view, previous = null, fresh = []) {
    const replay = Boolean(app.controller?.isReplay);
    $('#hint').hidden = !(isLocal() && view.mode === 'practice');
    $('#hint').setAttribute('aria-pressed', String(app.settings.hint));
    $('#speed').hidden = !replay;
    $('#replay-label').hidden = !replay;
    $('#result-button').hidden = view.phase !== 'end';
    renderTable(view, fresh);
    renderPlayers(view);
    renderControls(view);
    tickClock();
}

function renderTable(view, fresh) {
    fitTable(FIELD_PILES);
    const flipped = new Set(fresh.filter(event => event.type === 'flip').map(event => event.pile ?? 0));
    // 場の配置は 6 つ。誰のものでもなく、めくるたびに順番に使う。次に置く配置に印をつける
    $('#table').innerHTML = view.piles.map((pile, index) => {
        const top = pile.top;
        const card = top === null ? '' : `<div class="card${flipped.has(index) && !reducedMotion() ? ' enter' : ''}" aria-label="${cardLabel(top)}">${cardSvg(top)}</div>`;
        const under = pile.count > 1 ? `<div class="card under">${cardSvg(top)}</div>` : '';
        const next = view.phase === 'play' && index === view.pileIndex ? ' next' : '';
        return `<div class="seat${next}" data-pile="${index}">
            <div class="slot">${under}${card}</div>
        </div>`;
    }).join('');
}

// 誰が何枚もらっているか（ボーナス点があれば +点）。各配置の枚数は表示しない
// お手つきがあった直後は、鳴らした人の札を赤くし、点が入った人の札に +1 を出す（場のカードは隠さない）
function renderPlayers(view) {
    const now = Date.now();
    app.fouls = app.fouls.filter(foul => foul.until > now);
    $('#players').innerHTML = view.players.map(player => {
        const fouled = app.fouls.some(foul => foul.seat === player.seat);
        const gained = app.fouls.filter(foul => foul.seat !== player.seat).length;
        const bonus = player.points ? `<span class="player-points">（札${player.cards}）</span>` : '';
        const badge = fouled ? '<span class="foul-badge ng">お手つき</span>' : gained ? `<span class="foul-badge">+${gained}</span>` : '';
        return `<span class="player-chip${fouled ? ' foul' : ''}" data-seat="${player.seat}"><span class="player-name">${escapeHtml(player.name)}</span><span class="player-count">${player.cards + player.points}点${bonus}</span>${badge}</span>`;
    }).join('');
}

function showFoul(seat) {
    app.fouls.push({ seat, until: Date.now() + FOUL_MS });
    if (app.view) renderPlayers(app.view);
    setTimeout(() => { if (app.view) renderPlayers(app.view); }, FOUL_MS + 20);
}

function renderControls(view) {
    const me = view.viewer === null ? null : view.players[view.viewer];
    const playing = view.phase === 'play' && !app.controller?.isReplay && Boolean(me);
    // 山札は共通で、時間でひとりでにめくれる（押すところではない。残りの枚数を見せる）
    $('#deck-art').innerHTML = view.stockCount > 0 ? backSvg() : '';
    $('#deck-label').textContent = `山札 ${view.stockCount}`;
    $('#bell').disabled = !playing;
    $('#turn-label').textContent = view.phase === 'play' ? `場 ${view.fieldCount}枚` : '';

    // れんしゅうのヒント：5つならベルに「いま5つ！」
    const five = playing && hintOn(view) && fiveFruits(view.piles.map(pile => pile.top)).length > 0;
    $('#five-flash').hidden = !five;
    $('#bell').classList.toggle('recommended', five);
}

// 卓の広さに収まる一番大きなカード（正方形）と列の数を選ぶ
function fitTable(count) {
    const wrap = $('#table-wrap');
    const width = wrap.clientWidth - 4;
    const height = wrap.clientHeight - 4;
    if (width <= 0 || height <= 0) return;
    const gap = width < 520 ? 8 : 12;
    const head = 0;
    let best = { cols: 2, cw: 0 };
    for (let cols = 2; cols <= Math.min(count, 6); cols++) {
        const rows = Math.ceil(count / cols);
        const cw = Math.min((width - gap * 1.5 * (cols - 1)) / cols, (height - gap * (rows - 1)) / rows - head, 210);
        if (cw > best.cw + 0.5) best = { cols, cw };
    }
    const root = document.documentElement.style;
    root.setProperty('--cols', best.cols);
    root.setProperty('--cw', `${Math.floor(best.cw)}px`);
    root.setProperty('--gap', `${gap}px`);
}

// ===== 演出 =====

function measureTable() {
    const rects = new Map();
    document.querySelectorAll('#table .seat').forEach(seat => {
        const card = seat.querySelector('.slot .card:not(.under)');
        if (card) rects.set(Number(seat.dataset.pile), { rect: card.getBoundingClientRect(), html: card.innerHTML });
    });
    return rects;
}

// 当たりのベル：表のカードが鳴らした人の所へ飛ぶ。まちがい：その人の札が赤くなり、ほかの人の札に +1 が出る
function animate(events, before, view) {
    for (const event of events) {
        if (app.bannerUntilFlip && (event.type === 'flip' || event.type === 'end')) hideBanner();
        if (event.type !== 'ring') continue;
        // 表のカードは、鳴らした人の枚数の札へ飛ぶ
        const target = document.querySelector(`#players .player-chip[data-seat="${event.seat}"]`) ?? $('#bell');
        const name = view.players[event.seat]?.name ?? '';
        const me = event.seat === view.viewer;
        if (event.ok) {
            showBanner(`${me ? humanName() : name}：ベル！ ${event.fruits.map(fruit => FRUIT_NAMES[fruit]).join('・')}が5つ　+${event.gained}枚\n${seconds(event.reaction)}`, event.cards);
            // オンラインは場が進み続けるので、誰かが当てたら、遊び方・ログの窓を閉じて盤を見せる
            if (app.controller?.isOnline) for (const dialog of [$('#help-dialog'), $('#log')]) if (dialog.open) dialog.close();
            if (!reducedMotion() && target) [...before.values()].forEach((from, i) => fly(from, target, i));
        } else {
            showFoul(event.seat);
            // 自分のお手つきは、何がいくつだったかを出す
            if (me && event.totals) showBanner(foulText(event.totals));
        }
        if (me || !app.controller?.isOnline) ringBell();
    }
}

function ringBell() {
    const bell = $('#bell');
    bell.classList.remove('ringing');
    void bell.offsetWidth;
    bell.classList.add('ringing');
}

function fly(from, target, index) {
    if (!from || !target) return;
    const { rect, html } = from;
    const to = target.getBoundingClientRect();
    const flyer = document.createElement('div');
    flyer.className = 'card flyer';
    flyer.innerHTML = html;
    Object.assign(flyer.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    document.body.appendChild(flyer);
    const dx = to.left + to.width / 2 - (rect.left + rect.width / 2);
    const dy = to.top + to.height / 2 - (rect.top + rect.height / 2);
    const animation = flyer.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0.2 }
    ], { duration: Motion.ms(FLY_MS), delay: Motion.ms(index * 40), easing: 'cubic-bezier(.5,0,.6,1)', fill: 'backwards' });
    const done = () => flyer.remove();
    Motion.track(animation, Motion.ms(FLY_MS + index * 40));
    animation.onfinish = done;
    setTimeout(done, FLY_MS + 600);
}

// 効果音：1回の更新に1つだけ。終わりは勝ち・負け、自分の当たりのベルは得た音、自分のまちがいは払う音、
// ほかの人のベルは知らせ、カードがめくれたら引く音
function playSounds(events, view) {
    const mine = (type, test = () => true) => events.some(event => event.type === type && event.seat === view.viewer && test(event));
    if (events.some(event => event.type === 'end')) {
        const winners = view.result?.winners ?? [];
        if (winners.length === 1 && winners[0] === view.viewer) music.play('win');
        else if (winners.includes(view.viewer)) music.play('notify');
        else music.play('lose');
    } else if (mine('ring', event => event.ok)) {
        music.play('gain');
    } else if (mine('ring', event => !event.ok)) {
        music.play('pay');
    } else if (events.some(event => event.type === 'ring')) {
        music.play('notify');
    } else if (events.some(event => event.type === 'flip')) {
        music.play('draw');
    }
}

function foulText(totals) {
    const list = totals.map((total, fruit) => (total ? `${FRUIT_NAMES[fruit]}${total}` : '')).filter(Boolean);
    return list.length ? `お手つき（5つはなし）\n${list.join('・')}` : 'お手つき（場にカードがありません）';
}

// cards を渡すと、当たった札の小さな絵を並べて、次の札がめくれるまで出す
function showBanner(text, cards) {
    const banner = $('#banner');
    banner.textContent = text;
    if (cards?.length) {
        const row = document.createElement('div');
        row.className = 'banner-cards';
        row.innerHTML = cards.map(card => `<div class="card" aria-label="${cardLabel(card)}">${cardSvg(card)}</div>`).join('');
        banner.appendChild(row);
    }
    app.bannerUntilFlip = Boolean(cards?.length);
    banner.hidden = false;
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
    clearTimeout(app.bannerTimer);
    app.bannerTimer = setTimeout(hideBanner, app.bannerUntilFlip ? WIN_BANNER_MS : BANNER_MS);
}

function hideBanner() {
    clearTimeout(app.bannerTimer);
    app.bannerUntilFlip = false;
    $('#banner').hidden = true;
}

function showToast(text) {
    const toast = $('#toast');
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(hideToast, TOAST_MS);
}

function hideToast() {
    clearTimeout(app.toastTimer);
    $('#toast').hidden = true;
}

// 操作を断られた（間に合わなかった・番でない・接続が切れたなど）
function onGameError(message) {
    app.pendingRing = false;
    const late = message === '間に合いませんでした';
    music.play(late ? 'cancel' : 'error');
    showToast(message);
}

// ===== 入力 =====

function ring(event) {
    event?.preventDefault?.();
    const view = app.view;
    if (!view || !app.controller || app.controller.isReplay || view.phase !== 'play' || view.viewer === null) return;
    if (app.pendingRing) return;
    app.pendingRing = Boolean(app.controller.isOnline);
    $('#bell').classList.add('pressed');
    setTimeout(() => $('#bell').classList.remove('pressed'), 120);
    if (!app.controller.send({ type: 'ring', version: view.tableVersion })) app.pendingRing = false;
}

function toggleHint() {
    app.settings.hint = !app.settings.hint;
    storage.save('settings', app.settings);
    if (app.view) render(app.view);
}

function showLog() {
    const logs = app.view?.logs ?? [];
    $('#log-list').innerHTML = logs.length ? logs.map(text => `<li>${escapeHtml(text)}</li>`).join('') : '<li>まだ記録はありません</li>';
    openDialog($('#log'));
    $('#log-list').scrollTop = $('#log-list').scrollHeight;
}

function openDialog(dialog) {
    app.controller?.pause();
    const note = dialog.querySelector('.running-note');
    if (note) note.hidden = !(app.controller?.isOnline && app.view?.phase === 'play');
    if (!dialog.open) dialog.showModal();
}

function onDialogClose() {
    if (!document.querySelector('dialog[open]') && !document.hidden) resumeLocal();
}

// ===== 結果 =====

// 終わった：ローカルの対戦は、利用者ごとの記録に結果を入れる
function onFinished(view) {
    if (!isLocal()) return;
    recordResult({
        game: GAME,
        id: `${GAME}-${app.controller.setup.seed}`,
        outcome: outcomeFromWinners(view.result.winners, view.viewer, view.players.length)
    });
}

function showResult() {
    const view = app.view;
    if (!view?.result || app.scene !== 'game') return;
    hideToast();
    const { standings, winners, reason } = view.result;
    let title;
    if (winners.length > 1 && winners.length === view.players.length) title = '引き分け';
        else if (winners.length > 1 && winners.includes(view.viewer)) title = '同点で1位';
    else if (winners.includes(view.viewer)) title = 'あなたの勝ち';
    else title = `${winners.map(seat => view.players[seat].name).join('・')}の勝ち`;
    if (app.controller?.isReplay) title = `リプレイ：${title}`;
    $('#result-title').textContent = title;
    const why = { deck: '山札がなくなりました。もらった枚数 + ボーナス点の合計が多い人の勝ち' }[reason] ?? '';
    $('#result-sub').textContent = why;
    // 自分が当てた速さ（そろってから鳴らすまで）。当てていなければ出さない
    const me = view.viewer === null ? null : view.players[view.viewer];
    $('#result-reaction').hidden = !me?.bells;
    if (me?.bells) $('#result-reaction').textContent = `あなたの反応：平均 ${seconds(me.reactionAverage)}・最速 ${seconds(me.reactionBest)}`;
    $('#result-body').innerHTML = standings.map(entry => {
        const player = view.players[entry.seat];
        const classes = entry.seat === view.viewer ? 'me' : '';
        return `<tr class="${classes}"><td>${entry.rank}</td><td>${escapeHtml(player.name)}</td><td>${entry.bells}</td><td>${entry.misses}</td><td>${entry.cards}</td><td>${entry.points}</td><td class="total">${entry.score}</td></tr>`;
    }).join('');
    $('#replay').hidden = Boolean(app.controller?.isOnline);
    $('#again').textContent = app.controller?.isOnline ? '再戦' : 'もう一度';
    openDialog($('#result-dialog'));
}

function rematch() {
    app.cancelResult?.();
    app.cancelResult = null;
    $('#result-dialog').close();
    if (app.controller?.isOnline) {
        online.rematch(); // ロビーを出し、ホストの「開始」で再戦する
        return;
    }
    const setup = app.controller?.isReplay ? app.controller.record : app.controller?.setup;
    if (!setup) return startGame(newSetup());
    startGame({ mode: setup.mode, players: setup.players, level: setup.level, speed: setup.speed });
}

function startReplay() {
    const record = app.controller?.isReplay ? app.controller.record : app.controller?.record?.();
    if (!record) return;
    $('#result-dialog').close();
    const controller = new ReplayController(record, { onUpdate: () => update() }, { speed: 1 });
    beginGame(controller);
    $('#speed').textContent = '×1';
}

function cycleSpeed() {
    const controller = app.controller;
    if (!controller?.isReplay) return;
    const next = REPLAY_SPEEDS[(REPLAY_SPEEDS.indexOf(controller.speed) + 1) % REPLAY_SPEEDS.length];
    controller.setSpeed(next);
    $('#speed').textContent = `×${next}`;
}

// ===== タイトルの絵・遊び方の図 =====

function renderArt() {
    // いちご 2・バナナ 4・いちご 3（いちごが5つ）とベル
    const cards = [5, 14 + 11, 8];
    $('#title-art').innerHTML = cards.map((card, i) => `<div class="card art-${i}">${cardSvg(card)}</div>`).join('')
        + `<div class="art-bell">${bellSvg()}</div>`;
    const row = list => list.map(card => `<div class="card">${cardSvg(card)}</div>`).join('');
    $('#help-five').innerHTML = row([5, 8, 14 * 2 + 0]);
    $('#help-miss').innerHTML = row([14 + 11, 14 + 5, 14 * 3 + 0]);
    renderHelpPictures($('#help'));
    $('#bell').innerHTML = bellSvg();
}

// ===== 初期化 =====

function saveSettings() {
    storage.save('settings', app.settings);
    renderTitle();
}

function bindSegmented(selector, apply) {
    $(selector).addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        apply(button.dataset);
        music.play('select');
        saveSettings();
    });
}

function init() {
    $('#card-defs').innerHTML = cardDefs();
    renderArt();

    bindSegmented('#mode-select', data => { app.settings.mode = data.mode; });
    bindSegmented('#cpu-count', data => { app.settings.cpus = Number(data.count); });
    bindSegmented('#level-select', data => { app.settings.level = data.level; });
    bindSegmented('#speed-select', data => { app.settings.speed = data.speed; });
    guardStart($('#start'), () => LocalGameController.peekSaved(), () => startGame(newSetup()));
    $('#resume').addEventListener('click', () => {
        const saved = LocalGameController.loadSaved();
        if (saved) startGame(saved);
        else {
            notifyBrokenSave();
            renderTitle();
        }
    });
    $('#online').addEventListener('click', () => online.open());
    $('#open-help-title').addEventListener('click', () => openDialog($('#help-dialog')));
    $('#open-help-game').addEventListener('click', () => openDialog($('#help-dialog')));
    $('#home').addEventListener('click', goHome);
    $('#hint').addEventListener('click', toggleHint);
    $('#log-button').addEventListener('click', showLog);
    $('#speed').addEventListener('click', cycleSpeed);
    $('#result-button').addEventListener('click', showResult);
    $('#again').addEventListener('click', rematch);
    $('#replay').addEventListener('click', startReplay);
    $('#result-home').addEventListener('click', () => {
        $('#result-dialog').close();
        goHome();
    });
    $('#bell').addEventListener('pointerdown', ring);
    $('#bell').addEventListener('click', event => event.preventDefault());
    $('#toast').addEventListener('click', hideToast);

    for (const dialog of document.querySelectorAll('dialog')) {
        dialog.addEventListener('close', onDialogClose);
        // 外側のタップと閉じるボタンで閉じる
        dialog.addEventListener('click', event => {
            if (event.target === dialog || event.target.closest('[data-close]')) dialog.close();
        });
    }

    // 別のタブを見ている間は時計を止める（ローカルだけ。オンラインは止まらない）
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) app.controller?.pause();
        else if (!document.querySelector('dialog[open]')) resumeLocal();
    });
    // 窓が見えたまま操作がほかに移ったときも止める
    window.addEventListener('blur', () => app.controller?.pause());
    window.addEventListener('focus', () => { if (!document.hidden && !document.querySelector('dialog[open]')) resumeLocal(); });

    // 長押しのメニューと、2本指の拡大を止める
    document.addEventListener('contextmenu', event => {
        if (!event.target.closest('input, textarea')) event.preventDefault();
    });
    preventZoom();

    window.addEventListener('resize', () => {
        if (app.view && app.scene === 'game') render(app.view);
    });

    showScene('title');
    // 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
    online.boot();

    registerServiceWorker();

    // 確認用（画面の確認スクリプトから状態を見る）
    window.__app = app;
}

init();
