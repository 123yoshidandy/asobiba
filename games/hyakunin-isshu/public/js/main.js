/**
 * 画面（タイトル・プレイ中・結果・決まり字の表）と入力
 * 画面はビューだけを見て描く。操作はコントローラーの send() に送る（ローカル・オンラインで同じ形）
 */

import LocalGameController from './game-controller.js';
import { MAX_PLAYERS, normalizeLevel, normalizeSize, normalizeSpeed } from './game.js';
import { poemOf } from './poems.js';
import { kimariji, decidedLength, byKimariji, headOf } from './kimariji.js';
import { torifuda } from './card-view.js';
import { renderHelpPictures } from './help-pictures.js';
import * as storage from './storage.js';
import { resultSound } from './game-view.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { notifyBrokenSave, guardStart } from './safe-storage.js';

const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const LEVELS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];
const SPEEDS = [{ value: 'slow', label: 'ゆっくり' }, { value: 'normal', label: 'ふつう' }, { value: 'fast', label: 'はやい' }];
const SIZE_OPTIONS = [{ value: 10, label: '10枚' }, { value: 12, label: '12枚' }, { value: 16, label: '16枚' }];
const PING_MIN_MS = 120;
const PING_MAX_MS = 1500;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const humanName = () => currentUser() || 'あなた';

const saved = storage.load('settings', {});
const app = {
    controller: null,
    view: null,
    lastEventId: null,
    lastReading: 0,
    resultShown: false,
    sent: null,          // 送って返事を待っている首の番号
    pingTimer: null,
    toastTimer: null,
    filter: 0,
    settings: {
        mode: saved?.mode === 'practice' ? 'practice' : 'cpu',
        cpus: [1, 2, 3].includes(saved?.cpus) ? saved.cpus : 1,
        level: normalizeLevel(saved?.level),
        size: normalizeSize(saved?.size),
        speed: normalizeSpeed(saved?.speed),
        hint: saved?.hint === true
    }
};

const saveSettings = () => storage.save('settings', app.settings);

// ===== タイトル =====

function showScene(scene) {
    $('#screen-title').hidden = scene !== 'title';
    $('#screen-game').hidden = scene !== 'game';
    if (scene === 'title') {
        clearTimeout(app.pingTimer);
        renderTitle();
    }
}

function renderTitle() {
    const mark = (selector, attr, value) => document.querySelectorAll(`${selector} button`).forEach((button) => {
        const on = button.dataset[attr] === String(value);
        button.classList.toggle('on', on);
        button.setAttribute('aria-checked', String(on));
    });
    const { mode, cpus, level, size, speed } = app.settings;
    mark('#mode-select', 'mode', mode);
    mark('#cpu-count', 'count', cpus);
    mark('#level-select', 'level', level);
    mark('#size-select', 'size', size);
    mark('#speed-select', 'speed', speed);
    for (const id of ['#cpu-count', '#level-select']) $(id).parentElement.hidden = mode === 'practice';
    $('#resume').hidden = !LocalGameController.peekSaved();
    $('#start').className = $('#resume').hidden ? 'primary' : 'secondary';
    $('#online').hidden = !online.available;
}

function newSetup() {
    const { mode, cpus, level, size, speed } = app.settings;
    const players = [{ name: humanName(), isCPU: false }];
    if (mode === 'cpu') for (let i = 0; i < cpus; i++) players.push({ name: CPU_NAMES[i], isCPU: true });
    const focus = mode === 'practice' ? storage.weakNumbers() : [];
    return { mode, players, level, size, speed, focus };
}

const listeners = { onUpdate: () => update(), onError: (message) => toast(message) };

function startGame(setup) {
    beginGame(new LocalGameController(setup, listeners));
}

function closeDialogs() {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

// ローカルとオンラインで同じ：前の対局の表示を消して、ビューを描く
function beginGame(controller) {
    if (app.controller && app.controller !== controller) app.controller.stop?.();
    app.controller = controller;
    app.view = null;
    app.lastEventId = null;
    app.lastReading = 0;
    app.resultShown = false;
    app.sent = null;
    $('#toast').hidden = true;
    closeDialogs();
    showScene('game');
    update();
}

function goHome() {
    if (app.controller?.isOnline) return online.confirmLeave();
    app.controller?.stop();
    app.controller = null;
    app.view = null;
    closeDialogs();
    showScene('title');
}

// ===== オンライン =====

const online = new NetplayLobby({
    title: '百人一首かるた',
    game: GAME,
    serverUrl: getServerUrl(),
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    settings: [
        { key: 'level', label: 'CPU の強さ', options: LEVELS },
        { key: 'size', label: '場の札', options: SIZE_OPTIONS },
        { key: 'speed', label: '読む速さ', options: SPEEDS }
    ],
    onStart: (controller) => beginGame(controller),
    onUpdate: () => update(),
    onError: (message) => { app.sent = null; toast(message); },
    onExit: () => {
        app.controller = null;
        app.view = null;
        closeDialogs();
        showScene('title');
    }
});

// 次の字が出る時刻・時間切れに、サーバーへ確かめさせる
function schedulePing() {
    clearTimeout(app.pingTimer);
    const { view, controller } = app;
    if (!view || !controller?.isOnline || view.phase !== 'play' || view.startedAt === null) return;
    const now = controller.net.serverNow() - view.startedAt;
    const delay = Math.min(PING_MAX_MS, Math.max(PING_MIN_MS, view.nextAt - now + 30));
    app.pingTimer = setTimeout(() => {
        app.controller?.net?.ping();
        schedulePing();
    }, delay);
}

// ===== 描画 =====

function update() {
    if (!app.controller) return;
    const view = app.controller.getView();
    if (!view) return;
    const first = app.lastEventId === null;
    const last = view.events.length ? view.events[view.events.length - 1].id : 0;
    const fresh = first ? [] : view.events.filter((event) => event.id > app.lastEventId);
    app.lastEventId = last;
    app.view = view;
    if (view.reading && view.reading.id !== app.lastReading) {
        if (app.lastReading) music.play('draw');
        app.lastReading = view.reading.id;
    }
    learn(view, fresh);
    render(view);
    feedback(view, fresh);
    schedulePing();
    if (view.phase === 'end' && !app.resultShown) {
        app.resultShown = true;
        finish(view, !first);
    }
}

// 苦手な札を覚える（自分の席だけ）
function learn(view, fresh) {
    if (view.viewer === null || fresh.length === 0) return;
    // お手つきは、同じ首の「流れた・取られた」と合わせて数えるので、その首の出来事を通して見る
    const ended = new Set(fresh.filter((e) => e.type === 'take' || e.type === 'miss').map((e) => e.read));
    if (!ended.size) return;
    const events = view.events.filter((e) => ended.has(e.read));
    storage.save('weak', storage.updateWeak(storage.load('weak', {}), events, view.viewer));
}

const me = (view) => (view.viewer === null ? null : view.players[view.viewer]);

// 直前の首の結果
function lastLine(view) {
    const event = [...view.events].reverse().find((e) => e.type === 'take' || e.type === 'miss');
    if (!event) return '';
    if (!event.no) return '誰も取りませんでした（あとでもう一度読みます）';
    const poem = poemOf(event.no);
    const who = event.type === 'take' ? `${view.players[event.seat].name}が取った` : event.onField ? '誰も取らなかった' : '空札';
    return `前の首（${escapeHtml(who)}）：${poem.lowerText}`;
}

function render(view) {
    const mine = me(view);
    $('#players').innerHTML = view.players.map((p) => `<span class="chip${p.seat === view.viewer ? ' me' : ''}${p.out ? ' out' : ''}">`
        + `<span class="chip-name">${escapeHtml(p.name)}</span><b>${p.score}</b></span>`).join('');
    $('#rest').textContent = `場の札 ${view.field.filter((c) => c.owner === null).length}枚`;
    const reading = view.reading;
    $('#reading-text').textContent = reading ? reading.text || (reading.id === 1 ? '札の場所を覚える時間' : '次の首') : '終了';
    $('#reading-note').innerHTML = [
        reading?.complete ? '上の句はここまで' : mine?.out ? 'この首は取れません' : '',
        lastLine(view)
    ].filter(Boolean).join('<br>');

    const practice = view.mode === 'practice' && !app.controller.isOnline;
    $('#hint').hidden = !practice;
    $('#hint').setAttribute('aria-pressed', String(app.settings.hint));
    const hinted = practice && app.settings.hint ? app.controller.hint() : null;

    renderField(view, hinted?.type === 'take' ? hinted.card : null);
    $('#pass').hidden = view.phase === 'end' || view.viewer === null; // 観戦者には出さない
    $('#pass').disabled = !mine || mine.out || !reading || reading.shown < 1;
    $('#result-button').hidden = view.phase !== 'end';
}

// 札の大きさと列の数を、場の広さに合わせる
function fitField(count) {
    const field = $('#field');
    const width = field.clientWidth;
    const height = field.clientHeight;
    if (width <= 0 || height <= 0) return;
    let best = { cols: 4, cw: 0, ch: 0 };
    for (let cols = 3; cols <= 8; cols++) {
        const rows = Math.ceil(count / cols);
        const cell = { w: (width - 6 * (cols - 1)) / cols, h: (height - 6 * (rows - 1)) / rows };
        const cw = Math.min(cell.w, cell.h * 0.82, 100);
        if (cw > best.cw + 0.5) best = { cols, cw, ch: Math.min(cell.h, cw * 1.36) };
    }
    const root = document.documentElement.style;
    root.setProperty('--cols', best.cols);
    root.setProperty('--cw', `${Math.floor(best.cw)}px`);
    root.setProperty('--ch', `${Math.floor(best.ch)}px`);
}

function renderField(view, hinted) {
    fitField(view.field.length);
    const field = $('#field');
    // 札の要素は作り直さない（押している間に字が出ても、指の下の札が変わらないように）
    const key = view.field.map((c) => c.no).join(',');
    if (field.dataset.key !== key) {
        field.dataset.key = key;
        field.innerHTML = view.field.map((c) => `<button type="button" class="card" data-no="${c.no}"></button>`).join('');
    }
    view.field.forEach((card, index) => {
        const el = field.children[index];
        const state = card.owner === null ? 'open' : String(card.owner);
        if (el.dataset.state !== state) {
            el.dataset.state = state;
            el.classList.toggle('gone', card.owner !== null);
            el.disabled = card.owner !== null;
            const lower = poemOf(card.no).lower;
            el.setAttribute('aria-label', card.owner === null ? lower : '取られた札');
            el.innerHTML = card.owner === null ? torifuda(lower) : escapeHtml(card.owner < 0 ? '流れた' : view.players[card.owner].name.slice(0, 5));
        }
        el.classList.toggle('hinted', card.no === hinted);
    });
}

function feedback(view, fresh) {
    for (const event of fresh) {
        if (event.type === 'take') {
            const mine = event.seat === view.viewer;
            music.play(mine ? 'gain' : 'capture');
            toast(`${mine ? 'あなた' : view.players[event.seat].name}が取った（${event.chars}字目・${(event.ms / 1000).toFixed(1)}秒）`);
        } else if (event.type === 'fault') {
            if (event.seat === view.viewer) {
                music.play('error');
                toast('お手つき！ −1点');
                const el = document.querySelector(`#field .card[data-no="${event.card}"]`);
                el?.classList.add('wrong');
                setTimeout(() => el?.classList.remove('wrong'), 700);
            } else toast(`${view.players[event.seat].name}がお手つき`);
        }
    }
}

function toast(message) {
    if (!message) return;
    const el = $('#toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => { el.hidden = true; }, 1600);
}

// ===== 結果・ログ・表 =====

function finish(view, live) {
    if (live) music.play(resultSound(view));
    // オンラインの結果は、サーバーが記録する
    if (live && !app.controller.isOnline && view.mode !== 'practice' && view.viewer !== null) {
        const seed = app.controller.setup?.seed ?? view.startedAt;
        recordResult({ game: GAME, id: `${GAME}-${seed}`, outcome: outcomeFromWinners(view.result.winners, view.viewer, view.players.length) });
    }
    showResult();
}

function showResult() {
    const view = app.view;
    if (!view || view.phase !== 'end') return;
    $('#result-dialog h2').textContent = view.players.length === 1 ? '練習の結果'
        : view.result.winners.length > 1 ? '引き分け' : `${view.players[view.result.winners[0]].name}の勝ち`;
    $('#result-body').innerHTML = [...view.players].sort((a, b) => b.score - a.score)
        .map((p) => `<tr><td>${escapeHtml(p.name)}</td><td>${p.cards}</td><td>${p.faults}</td><td>${p.score}</td></tr>`).join('');
    const times = view.events.filter((e) => e.type === 'take' && e.seat === view.viewer).map((e) => e.ms);
    $('#result-reaction').textContent = times.length
        ? `取った札の平均 ${(times.reduce((a, b) => a + b, 0) / times.length / 1000).toFixed(2)}秒（1字目が出てから）` : '';
    if (!$('#result-dialog').open) $('#result-dialog').showModal();
}

function logLine(view, event) {
    const name = event.seat === undefined ? '' : escapeHtml(view.players[event.seat].name);
    const poem = (no) => (no ? `${no}番「${poemOf(no).upperText}／${poemOf(no).lowerText}」` : '');
    if (event.type === 'take') return `${name}が取った（${event.chars}字目）${poem(event.no)}`;
    if (event.type === 'fault') return `${name}がお手つき（${poemOf(event.card).lowerText}）`;
    if (event.type === 'pass') return `${name}が見送った`;
    if (event.type === 'miss') return event.onField ? `誰も取らなかった${poem(event.no)}` : `空札${poem(event.no)}`;
    return '終了';
}

function showLog() {
    const view = app.view;
    if (!view) return;
    $('#log-list').innerHTML = [...view.events].reverse().map((e) => `<li>${e.read}首目：${logLine(view, e)}</li>`).join('') || '<li>まだ何も起きていません</li>';
    $('#log').showModal();
}

function renderTable() {
    const weak = new Set(storage.weakNumbers());
    const filters = [[0, '全部'], [1, '1字'], [2, '2字'], [3, '3字'], [4, '4字〜'], [-1, '苦手']];
    $('#table-filter').innerHTML = filters.map(([value, label]) => `<button type="button" role="radio" data-filter="${value}" aria-checked="${value === app.filter}" class="${value === app.filter ? 'on' : ''}">${label}</button>`).join('');
    const show = (no) => {
        const length = decidedLength(no);
        if (app.filter === 0) return true;
        if (app.filter === -1) return weak.has(no);
        return app.filter === 4 ? length >= 4 : length === app.filter;
    };
    let head = '';
    $('#table-list').innerHTML = byKimariji().filter(show).map((no) => {
        const poem = poemOf(no);
        const mark = kimariji(no);
        const upper = poem.upper.replace(/ /g, '');
        const group = headOf(no);
        const title = group === head ? '' : `<li class="head">「${group}」</li>`;
        head = group;
        return `${title}<li><span class="kami"><b>${mark}</b>${upper.slice(mark.length)}</span><span class="shimo">${poem.lower}</span>`
            + `<small>${no}番　${poem.author}（${poem.authorKana}）　決まり字${mark.length}字${weak.has(no) ? '　苦手' : ''}</small></li>`;
    }).join('') || '<li>まだありません</li>';
}

// ===== 操作 =====

function send(command) {
    const view = app.view;
    if (!view?.reading || !app.controller) return;
    const mine = me(view);
    if (!mine || mine.out || app.sent === view.reading.id) return;
    // オンラインは、返事が来るまで次を送らない
    if (app.controller.isOnline) {
        app.sent = view.reading.id;
        setTimeout(() => { app.sent = null; }, 800);
    }
    app.controller.send({ ...command, reading: view.reading.id });
}

// 早取りなので、指が触れた時に取る（キーボードや読み上げは click）
function takeFrom(event) {
    const card = event.target.closest('.card');
    if (!card || card.disabled || event.button > 0) return;
    if (!app.view?.reading?.shown) return toast('まだ読まれていません');
    send({ type: 'take', card: Number(card.dataset.no) });
}
$('#field').addEventListener('pointerdown', takeFrom);
$('#field').addEventListener('click', (event) => { if (event.detail === 0) takeFrom(event); });
$('#pass').addEventListener('click', () => send({ type: 'pass' }));

const choose = (selector, key, attr, convert = (v) => v) => $(selector).addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    app.settings[key] = convert(button.dataset[attr]);
    saveSettings();
    renderTitle();
});
choose('#mode-select', 'mode', 'mode');
choose('#cpu-count', 'cpus', 'count', Number);
choose('#level-select', 'level', 'level');
choose('#size-select', 'size', 'size', Number);
choose('#speed-select', 'speed', 'speed');

guardStart($('#start'), () => (LocalGameController.peekSaved() ? {} : null), () => startGame(newSetup()));
$('#resume').addEventListener('click', () => {
    const data = LocalGameController.loadSaved();
    if (!data) {
        notifyBrokenSave();
        return renderTitle();
    }
    startGame(data);
});
$('#online').addEventListener('click', () => online.open());
$('#home').addEventListener('click', goHome);
$('#result-home').addEventListener('click', goHome);
$('#again').addEventListener('click', () => {
    $('#result-dialog').close();
    if (app.controller?.isOnline) return online.rematch();
    const { mode, players, level, size, speed } = app.controller.setup;
    startGame({ mode, players, level, size, speed, focus: mode === 'practice' ? storage.weakNumbers() : [] });
});
$('#result-button').addEventListener('click', showResult);
$('#hint').addEventListener('click', () => {
    app.settings.hint = !app.settings.hint;
    saveSettings();
    if (app.view) render(app.view);
});
$('#log-button').addEventListener('click', showLog);
$('#open-table').addEventListener('click', () => {
    renderTable();
    $('#table-dialog').showModal();
});
$('#table-filter').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    app.filter = Number(button.dataset.filter);
    renderTable();
});

// 遊び方を開いている間は、ひとりの対局の時計を止める（オンラインは進む）
const hold = () => { if (!app.controller?.isOnline) app.controller?.pause(); };
const release = () => {
    if (!app.controller?.isOnline && !document.hidden && !$('#help-dialog').open && !$('#log').open && !$('#away-dialog').open) app.controller?.resume();
};
// ほかへ移ったら止める。CPU がいる対局は、戻っても「再開する」を押すまで動かさない
const holdAway = () => {
    const controller = app.controller;
    hold();
    if (!controller || controller.isOnline || controller.game.isOver || !controller.game.players.some((p) => p.isCPU)) return;
    if (!document.querySelector('dialog[open]')) $('#away-dialog').showModal();
};
const openHelp = () => {
    hold();
    for (const note of document.querySelectorAll('.running-note')) note.hidden = !app.controller?.isOnline;
    $('#help-dialog').showModal();
};
$('#open-help-title').addEventListener('click', openHelp);
$('#open-help-game').addEventListener('click', openHelp);
$('#log-button').addEventListener('click', hold);
for (const id of ['#help-dialog', '#log', '#away-dialog']) $(id).addEventListener('close', release);
for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', (event) => { if (event.target.closest('[data-close]') || (event.target === dialog && dialog.id !== 'away-dialog')) dialog.close(); });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) holdAway(); else release(); });
// 窓が見えたまま操作がほかに移ったときも止める
window.addEventListener('blur', holdAway);
window.addEventListener('focus', release);
window.addEventListener('pagehide', () => app.controller?.persist?.());
window.addEventListener('resize', () => { if (app.view) render(app.view); });

preventZoom();
renderHelpPictures($('#help'));
showScene('title');
online.boot();
// 確かめるときに、ページの外から状態を見られるようにする
app.online = online;
window.__app = app;
registerServiceWorker();
