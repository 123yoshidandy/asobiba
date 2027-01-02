/**
 * 画面（タイトル・プレイ中・結果）と入力
 * 画面はビューだけを見て描く。操作はコントローラーの send() に送る（ローカル・オンライン・リプレイで同じ形）
 * 時計：ローカルはコントローラーの now()、オンラインはサーバーの時刻から始まりの時刻を引いたもの
 *
 * 操作：場札を押す → 出せる台札が1つならそこへ出す。2つなら場札を選んだ状態にして、台札を押して出す
 * 4人（2組）では、自分の場札の上に組の相手（味方）の場札を並べ、同じように押して出せる
 */

import { say, follow, resetAnnounce } from './announce.js';
import LocalGameController, { ReplayController } from './game-controller.js';
import { fits, normalizeLevel, teamOf, SLOTS, TEAM_PLAYERS, cardLabel } from './game.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import * as storage from './storage.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

const humanName = () => currentUser() || 'あなた';
const LEVELS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];
const JOKER_OPTIONS = [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }];
const TEAM_OPTIONS = [{ value: 'off', label: '2人' }, { value: 'on', label: '4人（2組）' }];
// 背の低い横向き（style.css の組の並びと同じ条件）
const LANDSCAPE = '(orientation: landscape) and (max-height: 500px)';
const RESULT_DELAY_MS = 900;
const CLOCK_MS = 200;
const TOAST_MS = 1500;
const BANNER_MS = 800;
const READY_MS = 1000;   // 止めた時計を動かす前の「よーい」
const FLY_MS = 170;
const REPLAY_SPEEDS = [1, 2, 4];
// オンライン：期限（めくり直し・CPU の手）にサーバーへ確かめさせる ping の間隔
const PING_MIN_MS = 120;
const PING_CPU_MS = 300;    // 相手が CPU（抜けた人の席）の間
const PING_MAX_MS = 5000;

const $ = selector => document.querySelector(selector);
const reducedMotion = () => !Motion.enabled();

// 動きを減らす設定を、CSS（data-motion）に伝える
const paintMotion = () => {
    document.documentElement.dataset.motion = Motion.enabled() ? 'normal' : 'off';
};
paintMotion();
Motion.onSpeedChange(paintMotion);

const app = {
    scene: 'title',
    controller: null,
    view: null,
    selected: null,         // 選んでいる場札 { seat, slot, card }（どちらの台札にも出せるとき）
    queued: null,           // 返事を待っている間に押された場札 { seat, slot }（返事が来たら出す）
    lastEventId: null,      // 演出と音を出したできごとの番号
    resultShown: false,
    cancelResult: null,     // 結果を出す待ちの取り消し（再戦などで古い対戦の結果が出ないようにする）
    settings: (s => ({ ...s, level: normalizeLevel(s.level), joker: s.joker === 'on' ? 'on' : 'off', teams: s.teams === 'on' ? 'on' : 'off' }))({ level: 'normal', joker: 'off', teams: 'off', ...storage.load('settings', {}) }),
    clockTimer: null,
    pingTimer: null,
    toastTimer: null,
    bannerTimer: null,
    readyTimer: null
};

const escapeHtml = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

// 1:05 の形
function formatTime(ms) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// 下に描く席（自分。観戦とリプレイでは席0）と、上に描く席
const mySeat = view => view.viewer ?? 0;
// 台札の並び：左が相手の側、右が自分の側（自分の山札は右、相手の山札は左に置く）。台札の番号は組の番号
const pileOrder = view => [1 - teamOf(mySeat(view)), teamOf(mySeat(view))];
const isTeams = view => view.players.length === TEAM_PLAYERS;
const partnerSeat = view => (mySeat(view) + 2) % TEAM_PLAYERS;
const teamLeft = (view, team) => view.players.reduce((sum, p) => sum + (teamOf(p.seat) === team ? p.left : 0), 0);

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
    const { level, joker, teams } = app.settings;
    const mark = (selector, attr, value) => document.querySelectorAll(`${selector} button`).forEach(button => {
        const on = button.dataset[attr] === String(value);
        button.classList.toggle('on', on);
        button.setAttribute('aria-checked', String(on));
    });
    mark('#level-select', 'level', level);
    mark('#joker-select', 'joker', joker);
    mark('#players-select', 'teams', teams);
    $('#online-row').hidden = !online.available;
}

function newSetup() {
    const { level, joker, teams } = app.settings;
    const cpus = Array.from({ length: teams === 'on' ? TEAM_PLAYERS - 1 : 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }));
    return { mode: 'cpu', players: [{ name: humanName(), isCPU: false }, ...cpus], level, joker: joker === 'on' };
}

function startGame(setup) {
    beginGame(new LocalGameController(setup, { onUpdate: () => update(), onError: (message) => onGameError(message) }));
}

function clearTransient() {
    app.cancelResult?.();
    app.cancelResult = null;
    app.selected = null;
    app.queued = null;
    hideToast();
    cancelReady();
    hideBanner();
    document.querySelectorAll('.flyer').forEach(flyer => flyer.remove());
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

// ローカル・オンライン・リプレイで同じ：前の対戦の表示を消して、コントローラーのビューを描く
function beginGame(controller) {
    if (app.controller && app.controller !== controller) app.controller.stop();
    app.controller = controller;
    app.view = null;
    app.lastEventId = null;
    app.resultShown = false;
    resetAnnounce();
    clearTransient();
    showScene('game');
    update();
}

function goHome() {
    // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
    if (app.controller?.isOnline) return online.confirmLeave();
    app.controller?.stop();
    app.controller = null;
    app.view = null;
    clearTransient();
    showScene('title');
}

// ===== オンライン対戦（入口とロビーは netplay-lobby.js の画面） =====

const online = new NetplayLobby({
    title: 'スピード',
    game: GAME,
    serverUrl: getServerUrl(),
    minPlayers: 2,
    maxPlayers: 4,
    protocol: 2,
    settings: [
        { key: 'level', label: 'CPU の強さ', options: LEVELS },
        { key: 'joker', label: 'ジョーカー', options: JOKER_OPTIONS },
        { key: 'teams', label: '人数', options: TEAM_OPTIONS }
    ],
    onStart: (controller) => beginGame(controller),
    onUpdate: () => update(),
    onError: (message) => onGameError(message),
    onExit: () => {
        app.controller = null;
        app.view = null;
        clearTransient();
        showScene('title');
    }
});
app.online = online;
// 部屋の人数は、人数の設定に合わせる（ロビーの表示と、CPU を足すボタン）
for (const key of ['minPlayers', 'maxPlayers']) {
    Object.defineProperty(online, key, { get: () => (online.controller?.lobby?.settings?.teams === 'on' ? TEAM_PLAYERS : 2), configurable: true });
}

// オンラインの対戦中は、めくり直しと CPU の手をサーバーに確かめさせるため ping を送る
// めくり直す時刻（ビューにある）に合わせ、相手が CPU の間は短い間隔で送る
function schedulePing(view) {
    clearTimeout(app.pingTimer);
    app.pingTimer = null;
    if (!view || !app.controller?.isOnline || view.phase !== 'play' || !view.startedAt) return;
    const now = app.controller.net.serverNow() - view.startedAt;
    const wakes = [PING_MAX_MS];
    if (view.nextFlipAt !== null) wakes.push(view.nextFlipAt + 30 - now);
    if (view.players.some(player => player.isCPU)) wakes.push(PING_CPU_MS);
    const delay = Math.max(PING_MIN_MS, Math.min(...wakes));
    app.pingTimer = setTimeout(() => {
        app.controller?.net?.ping();
        schedulePing(app.view);
    }, delay);
}

// ===== 時計 =====

// 始まりからの経過ミリ秒（終わっていれば終わりの時刻）
function clockNow(view = app.view) {
    if (!view || !app.controller) return 0;
    if (view.phase === 'end') return view.endT ?? view.lastT;
    if (app.controller.isOnline) return view.startedAt ? Math.max(0, app.controller.net.serverNow() - view.startedAt) : 0;
    return app.controller.now();
}

function tickClock() {
    if (app.view) $('#clock').textContent = formatTime(clockNow(app.view));
}

// ===== 描画 =====

function update() {
    if (!app.controller) return;
    const view = app.controller.getView();
    if (!view) return;
    const previous = app.view;
    const lastId = view.events.length ? view.events[view.events.length - 1].id : 0;
    const fresh = app.lastEventId === null ? [] : view.events.filter(event => event.id > app.lastEventId);
    app.lastEventId = Math.max(app.lastEventId ?? 0, lastId);

    app.view = view;
    render(view, fresh);
    animate(fresh, view);
    announceFresh(view, fresh);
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

    // 返事を待っている間に押された場札を、今の場で出し直す
    if (app.queued !== null && !app.controller.awaitingResponse) {
        const { seat, slot } = app.queued;
        app.queued = null;
        pressCard(seat, slot);
    }
}

// 読み上げは、相手の手・めくり直し・手詰まりだけ（自分の手は読まない）
function announceFresh(view, fresh) {
    for (const event of fresh) {
        const actor = event.by ?? event.seat;
        if (event.type === 'play' && actor !== mySeat(view)) say(`${teamOf(actor) === teamOf(mySeat(view)) ? '味方' : '相手'}が${cardLabel(event.card)}を出した`);
        if (event.type === 'flip') say(`スピード！ 台札は${event.cards.map(cardLabel).join('と')}`);
    }
    follow('wait', view.phase === 'play' && view.stuck && view.flips > 0 ? 'どちらも出せません' : '');
}

const isLocal = () => !app.controller?.isOnline && !app.controller?.isReplay;
// 自分で操作できるか（対戦中で、観戦でもリプレイでもない）
const canPlay = view => Boolean(view && app.controller && !app.controller.isReplay && view.phase === 'play' && view.viewer !== null);

function render(view, fresh = []) {
    fitCards();
    const replay = Boolean(app.controller?.isReplay);
    const me = view.players[mySeat(view)];
    const teams = isTeams(view);
    const myTeam = teamOf(me.seat);
    const opps = view.players.filter(player => teamOf(player.seat) !== myTeam);
    const partner = teams ? view.players[partnerSeat(view)] : null;
    const playing = canPlay(view);
    $('#speed').hidden = !replay;
    $('#replay-label').hidden = !replay;
    $('#result-button').hidden = view.phase !== 'end';

    // 選んでいる場札が、もうどちらにも出せなければ外す
    const held = app.selected;
    if (held !== null && (!playing || view.players[held.seat].tableau[held.slot] !== held.card || pilesFor(view, held.seat, held.slot).length === 0)) app.selected = null;

    const drawn = new Set(fresh.filter(event => event.type === 'play' && event.drawn).map(event => `${event.seat}-${event.slot}`));
    const landed = new Set(fresh.flatMap(event => (event.type === 'play' ? [event.pile] : event.type === 'flip' ? [0, 1] : [])));
    const enter = key => (drawn.has(key) && !reducedMotion() ? 'enter' : '');
    const landing = pile => (landed.has(pile) && !reducedMotion() ? 'landing' : '');

    $('#opp-name').textContent = teams ? '相手の組' : opps[0].name;
    $('#opp-left').textContent = `残り ${teamLeft(view, 1 - myTeam)}枚`;
    $('#my-name').textContent = view.viewer === null ? me.name : 'あなた';
    $('#my-left').textContent = teams ? `残り ${me.left}枚（組で${teamLeft(view, myTeam)}枚）` : `残り ${me.left}枚`;

    const shown = player => player.tableau.map((card, slot) => `<div class="slot" data-seat="${player.seat}" data-slot="${slot}">${card === null ? '' : cardHtml(card, enter(`${player.seat}-${slot}`))}</div>`).join('');
    const oppTableau = $('#opp-tableau');
    oppTableau.classList.toggle('pairs', teams);
    oppTableau.innerHTML = teams
        ? opps.map(player => `<div class="group"><span class="group-name"><span class="gn">${escapeHtml(player.name)}</span><b>${player.left}枚</b></span><div class="group-cards">${shown(player)}</div></div>`).join('')
        : shown(opps[0]);

    const targets = app.selected === null ? [] : pilesFor(view, app.selected.seat, app.selected.slot);
    // 山札は組ごとにまとめて1つ見せる
    const stock = (team, label) => {
        const count = view.players.reduce((sum, player) => sum + (teamOf(player.seat) === team ? player.stockCount : 0), 0);
        return `<div class="stock" data-stock="${team}">
        <div class="slot">${count > 0 ? backHtml() : ''}</div><span class="stock-count">${label} ${count}</span></div>`;
    };
    $('#center').innerHTML = stock(1 - myTeam, '山札') + pileOrder(view).map(pile => {
        const { top, count } = view.piles[pile];
        const classes = ['pile', targets.includes(pile) ? 'target' : ''].join(' ').trim();
        return `<button type="button" class="${classes}" data-pile="${pile}" aria-label="台札">
            <div class="slot">${count > 1 ? '<div class="card under"></div>' : ''}${top === null ? '' : cardHtml(top, landing(pile))}</div></button>`;
    }).join('') + stock(myTeam, '山札');

    const buttons = (player, label) => player.tableau.map((card, slot) => {
        const selected = app.selected?.seat === player.seat && app.selected.slot === slot;
        const classes = ['slot', selected ? 'selected' : ''].join(' ').trim();
        return `<button type="button" class="${classes}" data-seat="${player.seat}" data-slot="${slot}" ${card === null || !playing ? 'disabled' : ''} aria-label="${label} ${slot + 1}">${card === null ? '' : cardHtml(card, enter(`${player.seat}-${slot}`))}</button>`;
    }).join('');
    $('#my-tableau').innerHTML = buttons(me, '場札');

    $('#partner-side').hidden = !teams;
    $('#partner-tableau').innerHTML = teams ? buttons(partner, '味方の場札') : '';
    if (teams) {
        $('#partner-name').textContent = `味方 ${partner.name}`;
        $('#partner-left').textContent = `残り ${partner.left}枚`;
    }

    // どちらも出せない間の知らせ（このあと「スピード！」でめくり直す）
    const wait = $('#wait');
    wait.hidden = !(view.phase === 'play' && view.stuck);
    wait.textContent = view.flips === 0 ? 'よーい…' : 'どちらも出せません…';
    tickClock();
}

// カードの大きさ：場札4枚が横に並び、相手の場札・台札・自分の場札が縦に収まる一番大きな幅
function fitCards() {
    const screen = $('#screen-game');
    screen.classList.toggle('teams', isTeams(app.view));
    const width = screen.clientWidth;
    const height = screen.clientHeight;
    if (width <= 0 || height <= 0) return;
    const teams = isTeams(app.view);
    const side = teams && window.matchMedia(LANDSCAPE).matches;
    let byWidth = (width - 16 - 3 * 8) / SLOTS;
    // 縦：相手の場札 0.62・台札 1.1・自分の場札 1（どれもカードの縦横比 1.4）と、上の帯・名前の行・余白
    let byHeight = (height - 190) / (1.4 * (0.62 + 1.1 + 1));
    // 組：味方の場札の段が増える。横向きは左に相手と台札、右に味方と自分を並べる
    if (teams) byHeight = (height - 230) / (1.4 * (0.6 + 1.1 + 0.8 + 1));
    if (side) {
        byWidth = (width - 90) / 7.5;
        byHeight = (height - 145) / 2.6;
    }
    const cw = Math.floor(Math.max(44, Math.min(byWidth, byHeight, 104)));
    const style = document.documentElement.style;
    style.setProperty('--cw', `${cw}px`);
    // 組のときの、相手の8枚の幅と、味方の場札（押すので 46px 以上）の幅
    const opponent = side ? Math.min(40, cw * 0.45) : Math.min(cw * 0.6, (width - 16 - 6 * 3 - 12) / 8);
    style.setProperty('--ow', `${Math.floor(opponent)}px`);
    style.setProperty('--pw', `${Math.floor(Math.max(46, cw * 0.8))}px`);
}

// ===== 演出 =====

// 出したカードは場札から台札へ、「スピード！」は山札から台札へ飛ぶ
function animate(events, view) {
    for (const event of events) {
        if (event.type === 'flip') showBanner('スピード！');
        if (reducedMotion()) continue;
        if (event.type === 'play') {
            fly($(`[data-seat="${event.seat}"][data-slot="${event.slot}"]`), $(`[data-pile="${event.pile}"] .slot`), cardHtml(event.card));
        } else if (event.type === 'flip') {
            event.cards.forEach((card, team) => {
                const seat = event.seats?.[team] ?? team;
                const from = event.from[team] === 'stock' ? $(`[data-stock="${team}"] .slot`) : $(`[data-seat="${seat}"][data-slot="${event.from[team]}"]`);
                fly(from, $(`[data-pile="${team}"] .slot`), cardHtml(card));
            });
        }
    }
}

function fly(from, target, html) {
    if (!from || !target) return;
    const rect = from.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    if (!rect.width || !to.width) return;
    const flyer = document.createElement('div');
    flyer.className = 'flyer';
    flyer.innerHTML = html;
    Object.assign(flyer.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
    document.body.appendChild(flyer);
    const dx = rect.left + rect.width / 2 - (to.left + to.width / 2);
    const dy = rect.top + rect.height / 2 - (to.top + to.height / 2);
    const animation = flyer.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${rect.width / to.width})` },
        { transform: 'none' }
    ], { duration: Motion.ms(FLY_MS), easing: 'cubic-bezier(.3,.7,.4,1)' });
    const done = () => flyer.remove();
    Motion.track(animation, Motion.ms(FLY_MS));
    animation.onfinish = done;
    setTimeout(done, FLY_MS + 400);
}

// 効果音：1回の更新に1つだけ。終わりは勝ち・負け、自分が出したら置く音、「スピード！」は引く音、相手が出したら知らせ
function playSounds(events, view) {
    const me = view.viewer;
    if (events.some(event => event.type === 'end')) {
        const winners = view.result?.winners ?? [];
        if (winners.length === view.players.length || me === null) music.play('notify');
        else music.play(winners.includes(me) ? 'win' : 'lose');
    } else if (events.some(event => event.type === 'play' && (event.by ?? event.seat) === me)) {
        music.play('place');
    } else if (events.some(event => event.type === 'flip')) {
        music.play('draw');
    } else if (events.some(event => event.type === 'play')) {
        music.play('notify');
    }
}

function showBanner(text, duration = BANNER_MS) {
    const banner = $('#banner');
    banner.textContent = text;
    banner.hidden = false;
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
    clearTimeout(app.bannerTimer);
    app.bannerTimer = setTimeout(hideBanner, duration);
}

function hideBanner() {
    clearTimeout(app.bannerTimer);
    $('#banner').hidden = true;
}

function showToast(text) {
    say(text);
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

// 操作を断られた（相手が先に出して間に合わなかった・接続が切れたなど）
function onGameError(message) {
    const late = message === '間に合いませんでした';
    music.play(late ? 'cancel' : 'error');
    showToast(message);
    if (app.view) render(app.view);
}

// ===== 入力 =====

// seat の場札 slot を出せる台札（番号の一覧）
function pilesFor(view, seat, slot) {
    const card = view.players[seat].tableau[slot];
    return [0, 1].filter(pile => fits(card, view.piles[pile].top));
}

function shake(seat, slot) {
    const el = $(`button[data-seat="${seat}"][data-slot="${slot}"]`);
    if (!el || reducedMotion()) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
}

// 場札を押した：出せる台札が1つならそこへ出す。2つなら選んで、台札を押すのを待つ。出せなければ知らせる
function pressCard(seat, slot) {
    const view = app.view;
    if (!canPlay(view) || (view.players[seat]?.tableau[slot] ?? null) === null) return;
    // オンライン：前の操作の返事を待っている間に押されたら、返事が来てから出す
    if (app.controller.awaitingResponse) {
        app.queued = { seat, slot };
        return;
    }
    const piles = pilesFor(view, seat, slot);
    if (piles.length === 0) {
        app.selected = null;
        music.play('error');
        render(view);
        shake(seat, slot);
        return;
    }
    if (piles.length === 1) return sendPlay(seat, slot, piles[0]);
    const same = app.selected?.seat === seat && app.selected.slot === slot;
    app.selected = same ? null : { seat, slot, card: view.players[seat].tableau[slot] };
    music.play(app.selected === null ? 'cancel' : 'select');
    render(view);
}

// 台札を押した：選んでいる場札を出す
function pressPile(pile) {
    const view = app.view;
    if (!canPlay(view) || app.selected === null || app.controller.awaitingResponse) return;
    const { seat, slot } = app.selected;
    if (!pilesFor(view, seat, slot).includes(pile)) return;
    sendPlay(seat, slot, pile);
}

// 組で遊ぶときは、どの札を見て出したかも添える（組の2人がどちらも出せるので、先に出されて次の札に替わることがある）
function sendPlay(seat, slot, pile) {
    app.selected = null;
    const view = app.view;
    const command = { type: 'play', slot, pile, count: view.piles[pile].count };
    if (isTeams(view)) command.card = view.players[seat].tableau[slot];
    if (seat !== view.viewer) command.owner = seat;
    app.controller.send(command);
}

function showLog() {
    const logs = app.view?.logs ?? [];
    $('#log-list').innerHTML = logs.length ? logs.map(text => `<li>${escapeHtml(text)}</li>`).join('') : '<li>まだ記録はありません</li>';
    openDialog($('#log'));
    $('#log-list').scrollTop = $('#log-list').scrollHeight;
}

function pauseGame() {
    cancelReady();
    app.controller?.pause();
}

function cancelReady() {
    if (app.readyTimer === null) return;
    clearTimeout(app.readyTimer);
    app.readyTimer = null;
    hideBanner();
}

// 止めた時計を動かす。CPU との対戦の途中なら、CPU がすぐ出さないように「よーい」を見せてから
// （その間も時計は止まったままなので、記録の時刻はずれない）
function resumeGame() {
    const controller = app.controller;
    if (!controller) return;
    if (!isLocal() || !controller.paused || app.view?.phase !== 'play') return controller.resume?.();
    cancelReady();
    showBanner('よーい…', READY_MS);
    app.readyTimer = setTimeout(() => {
        app.readyTimer = null;
        hideBanner();
        controller.resume();
    }, READY_MS);
}

function openDialog(dialog) {
    pauseGame();
    if (!dialog.open) dialog.showModal();
}

function onDialogClose() {
    if (!document.querySelector('dialog[open]') && !document.hidden) resumeGame();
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
    const { standings, winners, time, flips } = view.result;
    const teams = isTeams(view);
    let title;
    if (winners.length === view.players.length) title = '引き分け';
    else if (winners.includes(view.viewer)) title = teams ? 'あなたの組の勝ち' : 'あなたの勝ち';
    else if (teams) title = view.viewer === null ? `${winners.map(seat => view.players[seat].name).join('・')}の組の勝ち` : '相手の組の勝ち';
    else title = `${view.players[winners[0]].name}の勝ち`;
    if (app.controller?.isReplay) title = `リプレイ：${title}`;
    $('#result-title').textContent = title;
    $('#result-sub').textContent = `時間 ${formatTime(time)}　スピード！ ${flips}回`;
    $('#result-body').innerHTML = standings.map(entry => {
        const player = view.players[entry.seat];
        const side = teams && view.viewer !== null && entry.seat !== view.viewer && teamOf(entry.seat) === teamOf(view.viewer) ? '（味方）' : '';
        return `<tr class="${entry.seat === view.viewer ? 'me' : ''}"><td>${escapeHtml(player.name)}${side}</td><td>${entry.plays}</td><td class="total">${entry.left}枚</td></tr>`;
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
    startGame({ mode: setup.mode, players: setup.players, level: setup.level, joker: setup.joker });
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
    // ハートの6・スペードの7・ダイヤの8（1つ違いがつながる）
    const cards = [26 + 5, 6, 39 + 7];
    $('#title-art').innerHTML = cards.map((card, i) => cardHtml(card, `art-${i}`)).join('');
    renderHelpPictures($('#help'));
}

// ===== 初期化 =====

function bindSegmented(selector, apply) {
    $(selector).addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        apply(button.dataset);
        music.play('select');
        storage.save('settings', app.settings);
        renderTitle();
    });
}

function init() {
    $('#card-defs').innerHTML = symbolsSvg();
    renderArt();

    bindSegmented('#level-select', data => { app.settings.level = data.level; });
    bindSegmented('#joker-select', data => { app.settings.joker = data.joker; });
    bindSegmented('#players-select', data => { app.settings.teams = data.teams; });
    $('#start').addEventListener('click', () => startGame(newSetup()));
    $('#online').addEventListener('click', () => online.open());
    $('#open-help-title').addEventListener('click', () => openDialog($('#help-dialog')));
    $('#open-help-game').addEventListener('click', () => openDialog($('#help-dialog')));
    $('#home').addEventListener('click', goHome);
    $('#log-button').addEventListener('click', showLog);
    $('#speed').addEventListener('click', cycleSpeed);
    $('#result-button').addEventListener('click', showResult);
    $('#again').addEventListener('click', rematch);
    $('#replay').addEventListener('click', startReplay);
    $('#result-home').addEventListener('click', () => {
        $('#result-dialog').close();
        goHome();
    });
    // 早さを競うので、離したとき（click）ではなく、押したとき（pointerdown）に出す
    for (const tableau of [$('#my-tableau'), $('#partner-tableau')]) {
        tableau.addEventListener('pointerdown', event => {
            const slot = event.target.closest('[data-slot]');
            if (!slot) return;
            event.preventDefault();
            pressCard(Number(slot.dataset.seat), Number(slot.dataset.slot));
        });
    }
    $('#center').addEventListener('pointerdown', event => {
        const pile = event.target.closest('[data-pile]');
        if (!pile) return;
        event.preventDefault();
        pressPile(Number(pile.dataset.pile));
    });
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
        if (document.hidden) pauseGame();
        else if (!document.querySelector('dialog[open]')) resumeGame();
    });
    // 窓が見えたまま操作がほかに移ったときも止める
    window.addEventListener('blur', () => pauseGame());
    window.addEventListener('focus', () => { if (!document.hidden && !document.querySelector('dialog[open]')) resumeGame(); });

    preventZoom();
    // 長押しのメニューと、2本指の拡大を止める
    document.addEventListener('contextmenu', event => {
        if (!event.target.closest('input, textarea')) event.preventDefault();
    });
    document.addEventListener('gesturestart', event => event.preventDefault());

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
