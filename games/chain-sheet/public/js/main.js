/**
 * 画面（タイトル・プレイ中・結果）と操作。画面はビューだけを見て描く
 */

import LocalGameController, { loadSavedGame, peekSavedGame } from './game-controller.js';
import { MAX_PLAYERS, DICE, normalizeLevel } from './game.js';
import { AREAS, AREA_NAMES, BONUS_NAMES, BONUS_LABELS } from './sheet.js';
import { sheetHtml, dieFace, gainOf, DIE_NAMES } from './board.js';
import { renderHelpPictures } from './help-pictures.js';
import * as storage from './storage.js';
import { resultSound } from './game-view.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { notifyBrokenSave, guardStart } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level-row'));

const LEVELS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];

const $ = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const saved = storage.load('settings', {});
const app = {
    cpus: [0, 1, 2, 3].includes(saved?.cpus) ? saved.cpus : 1,
    level: normalizeLevel(saved?.level),
    controller: null,
    view: null,
    die: null,          // 選んでいるダイス
    shown: null,        // 見ている用紙の席（null は自分か、番の人）
    hinted: null,
    log: [],
    lastEventId: 0,
    resultShown: false
};

// ---- タイトル ----

function showScreen(name) {
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
}

function renderTitle() {
    for (const button of document.querySelectorAll('[data-cpus]')) button.setAttribute('aria-checked', String(Number(button.dataset.cpus) === app.cpus));
    for (const button of document.querySelectorAll('[data-level]')) button.setAttribute('aria-checked', String(button.dataset.level === app.level));
    $('level-row').hidden = app.cpus === 0;
    const best = storage.load('best', 0);
    $('record').textContent = app.cpus === 0 && best ? `1人の最高 ${best} 点` : '';
    const save = peekSavedGame();
    $('resume').hidden = !save;
    $('start').className = `btn ${save ? 'secondary' : 'primary'}`;
    $('online').hidden = !online.available;
}

function showTitle() {
    closeDialogs();
    showScreen('title');
    renderTitle();
}

const listeners = { onUpdate: () => update(), onError: (message) => toast(message) };

function beginGame(controller) {
    if (app.controller && app.controller !== controller) app.controller.stop?.();
    app.controller = controller;
    Object.assign(app, { view: null, die: null, shown: null, hinted: null, log: [], lastEventId: 0, resultShown: false });
    closeDialogs();
    showScreen('game');
    update();
    controller.resume?.();
}

function startGame() {
    const players = [{ name: currentUser() || 'あなた', isCPU: false }];
    for (let i = 1; i <= app.cpus; i++) players.push({ name: `CPU${i}`, isCPU: true });
    beginGame(new LocalGameController({ players, options: { seed: createSeed(), cpuLevel: app.level } }, listeners));
}

function goHome() {
    if (app.controller?.isOnline) return online.confirmLeave();
    app.controller?.stop();
    app.controller = null;
    showTitle();
}

const online = new NetplayLobby({
    title: 'ガンツ・シェーン・クレバー',
    game: GAME,
    serverUrl: getServerUrl(),
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: LEVELS }],
    onStart: (controller) => beginGame(controller),
    onUpdate: () => update(),
    onError: (message) => toast(message),
    onExit: () => {
        app.controller = null;
        showTitle();
    }
});

// ---- 描画 ----

const nameOf = (view, seat) => (seat === view.viewer ? 'あなた' : view.players[seat].name);

function describe(view, event) {
    if (event.type === 'round') return `${event.round}巡目：全員に「${BONUS_NAMES[event.bonus]}」`;
    const got = event.got.length ? `（+${event.got.map((b) => BONUS_LABELS[b]).join('・+')}）` : '';
    const what = event.die ? `${DIE_NAMES[event.die]}のダイスで${AREA_NAMES[event.area]}に${event.value}` : `ボーナスで${AREA_NAMES[event.area]}に印`;
    return `${nameOf(view, event.seat)}：${what}${got}`;
}

function update() {
    if (!app.controller) return;
    const view = app.controller.getView();
    if (!view) return;
    const fresh = view.events.filter((event) => event.id > app.lastEventId);
    const first = !app.view;
    if (fresh.length) app.lastEventId = fresh.at(-1).id;
    app.log.push(...fresh.map((event) => describe(view, event)));
    const changed = !app.view || app.view.commandCount !== view.commandCount;
    app.view = view;
    if (changed) {
        app.hinted = null;
        if (!view.choices.includes(app.die)) app.die = null;
        if (view.actor === view.viewer) app.shown = null;
    }
    if (!first) {
        const marks = fresh.filter((event) => event.type === 'mark');
        if (marks.some((event) => event.got.length)) music.play('gain');
        else if (marks.length) music.play('place');
    }
    render();
    if (view.phase === 'end' && !app.resultShown) {
        app.resultShown = true;
        finish(view, !first);
    }
}

const myTurn = (view) => view.viewer !== null && view.actor === view.viewer;

function message(view) {
    if (view.phase === 'end') return '終了';
    if (!myTurn(view)) return `${view.players[view.actor].name}の番です`;
    if (view.pending) return `ボーナス：${AREA_NAMES[view.pending.area]}の好きなますを選びます`;
    if (view.phase === 'roll') return view.picked.length ? `${view.picked.length + 1}回目を振ります` : 'ダイスを振ります';
    if (!view.moves.length) return view.phase === 'pick' ? '付けられる目がありません' : '付けられないので、先へ進みます';
    const extra = view.phase === 'extra' || view.phase === 'passiveExtra';
    if (!app.die) return extra ? '+1：もう1個使えます' : view.phase === 'passive' ? '盆から1個選びます' : 'ダイスを1個選びます';
    return '光るますを押します';
}

// 選んでいるダイスで付けられるます（ボーナスの場所を選ぶときは、そのます）
function targetsFor(view, seat) {
    if (seat !== view.viewer || !myTurn(view)) return new Map();
    const sheet = view.players[seat].sheet;
    const moves = view.pending ? view.moves : view.moves.filter((move) => move.die === app.die);
    return new Map(moves.map((move) => [`${move.area}:${move.cell}`, gainOf(sheet, move, move.die ? view.dice[move.die] : 0)]));
}

function render() {
    const { view } = app;
    const seat = app.shown ?? view.viewer ?? view.active;
    const player = view.players[seat];
    $('round').textContent = `${view.round}/${view.rounds}巡`;
    $('players').innerHTML = view.players.map((p) => `<button type="button" class="chip${p.seat === seat ? ' shown' : ''}${p.seat === view.actor ? ' turn' : ''}" data-seat="${p.seat}">`
        + `<span class="chip-name">${escapeHtml(p.name)}</span><b>${p.score}</b></button>`).join('');
    $('sheet').innerHTML = sheetHtml(player.sheet, targetsFor(view, seat), player.areas, player.stars);
    if (app.hinted) $('sheet').querySelector(`[data-area="${app.hinted.area}"][data-cell="${app.hinted.cell}"]`)?.classList.add('hinted');

    const mine = view.viewer === null ? null : view.players[view.viewer];
    $('owned').textContent = mine ? `使える：振り直し ${mine.sheet.rerolls}・+1 ${mine.sheet.extras}` : '観戦しています';
    $('message').textContent = seat !== view.viewer && view.viewer !== null && app.shown !== null ? `${player.name}の用紙を見ています` : message(view);

    $('dice').innerHTML = DICE.map((die) => {
        const usable = myTurn(view) && !view.pending && view.choices.includes(die) && view.moves.some((move) => move.die === die);
        const place = view.picked.includes(die) ? '選んだ' : view.tray.includes(die) ? '盆' : view.rolled.includes(die) ? '' : '未';
        const sum = die === 'blue' ? `和${view.dice.blue + view.dice.white}` : '';
        const state = place && place !== '未' ? place : sum;
        return `<button type="button" class="die ${die}${usable ? ' usable' : ''}${app.die === die ? ' selected' : ''}${place === '未' ? ' idle' : ''}" data-die="${die}"`
            + ` aria-label="${DIE_NAMES[die]}の${view.dice[die]}"${usable ? '' : ' aria-disabled="true"'}>${dieFace(view.dice[die])}<small>${DIE_NAMES[die]}${state ? `<span class="d-sep">・</span><span class="d-state">${state}</span>` : ''}</small></button>`;
    }).join('');

    const turn = myTurn(view) && !view.pending;
    const extra = view.phase === 'extra' || view.phase === 'passiveExtra';
    $('roll').hidden = !(turn && view.phase === 'roll');
    $('reroll').hidden = !(turn && view.phase === 'pick');
    $('reroll').disabled = !mine?.sheet.rerolls;
    const canSkip = turn && (extra || ((view.phase === 'pick' || view.phase === 'passive') && !view.moves.length));
    $('skip').hidden = !canSkip;
    $('skip').textContent = extra ? '+1を使わない' : '先へ進む';
    $('hint').hidden = app.controller.isOnline;
    $('hint').disabled = !turn && !(view.pending && myTurn(view));
    $('result-button').hidden = view.phase !== 'end';
}

function toast(text) {
    if (!text) return;
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

// ---- 結果 ----

function finish(view, live) {
    const solo = view.players.length === 1;
    if (live) music.play(resultSound(view));
    // オンラインの結果は、サーバーが記録する
    if (live && !app.controller.isOnline && view.viewer !== null) {
        const seed = app.controller.game?.seed ?? `${view.commandCount}-${view.players.map((p) => p.score).join('-')}`;
        recordResult({ game: GAME, id: `${GAME}-${seed}`, outcome: solo ? null : outcomeFromWinners(view.result.winners, view.viewer, view.players.length) });
        if (solo && view.players[0].score > storage.load('best', 0)) storage.save('best', view.players[0].score);
    }
    showResult();
}

function showResult() {
    const { view } = app;
    if (!view || view.phase !== 'end') return;
    const solo = view.players.length === 1;
    $('result-title').textContent = solo ? `${view.players[0].score} 点`
        : view.result.winners.length > 1 ? '引き分け' : `${view.players[view.result.winners[0]].name}の勝ち`;
    const row = (label, pick) => `<tr><th>${label}</th>${view.players.map((p) => `<td>${pick(p)}</td>`).join('')}</tr>`;
    $('result-table').innerHTML = row('', (p) => escapeHtml(p.name))
        + AREAS.map((area) => row(AREA_NAMES[area], (p) => p.areas[area])).join('') + row('星', (p) => p.stars) + row('合計', (p) => p.score);
    $('result-best').textContent = solo ? `1人の最高 ${storage.load('best', 0)} 点` : '';
    openDialog($('result'));
}

function openDialog(dialog) {
    if (!dialog.open) dialog.showModal();
}
function closeDialogs() {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

// ---- 操作 ----

const send = (command) => app.controller?.send(command);

$('dice').addEventListener('click', (event) => {
    const button = event.target.closest('[data-die]');
    if (!button || !app.view) return;
    if (!button.classList.contains('usable')) return toast('そのダイスは、今は使えません');
    app.die = button.dataset.die;
    app.shown = null;
    music.play('select');
    render();
});

// ますを押す。欄の中で光るますが1つだけなら、欄のどこを押してもよい
$('sheet').addEventListener('click', (event) => {
    const section = event.target.closest('[data-section]');
    if (!section || !app.view || !myTurn(app.view) || app.shown !== null) return;
    const hits = section.querySelectorAll('.cell.hit');
    const cell = event.target.closest('.cell.hit') ?? (hits.length === 1 ? hits[0] : null);
    if (!cell) {
        if (!app.die && !app.view.pending && app.view.moves.length) toast('先にダイスを選びます');
        return;
    }
    const index = Number(cell.dataset.cell);
    if (app.view.pending) return send({ type: 'bonus', cell: index });
    send({ type: 'pick', die: app.die, area: cell.dataset.area, cell: index });
});

$('players').addEventListener('click', (event) => {
    const button = event.target.closest('[data-seat]');
    if (!button || !app.view) return;
    const seat = Number(button.dataset.seat);
    app.shown = seat === app.view.viewer ? null : seat;
    render();
});

// 「振る」の場所に「振り直す」が出るので、素早い二度押しの2回目は受けない（キーボードは detail が 0 なので通す）
const TAP_GUARD_MS = 400;
let rollGuardUntil = 0;
$('roll').addEventListener('click', () => { rollGuardUntil = performance.now() + TAP_GUARD_MS; music.play('dice'); send({ type: 'roll' }); });
$('reroll').addEventListener('click', (event) => {
    if (event.detail > 0 && performance.now() < rollGuardUntil) return;
    rollGuardUntil = performance.now() + TAP_GUARD_MS;
    music.play('dice');
    send({ type: 'reroll' });
});
$('skip').addEventListener('click', () => send({ type: 'skip' }));
$('hint').addEventListener('click', () => {
    const move = app.controller?.hint?.();
    if (!move) return;
    app.shown = null;
    if (move.type === 'pick') {
        app.die = move.die;
        app.hinted = move;
    } else if (move.type === 'bonus') app.hinted = { area: app.view.pending.area, cell: move.cell };
    else return toast({ roll: 'ダイスを振ります', reroll: '振り直すのがおすすめです', skip: '使わずに進むのがおすすめです' }[move.type]);
    render();
});

const choose = (attr, apply) => document.querySelectorAll(`[data-${attr}]`).forEach((button) => button.addEventListener('click', () => {
    apply(button.dataset[attr]);
    storage.save('settings', { cpus: app.cpus, level: app.level });
    renderTitle();
}));
choose('cpus', (value) => { app.cpus = Number(value); });
choose('level', (value) => { app.level = normalizeLevel(value); });

guardStart($('start'), () => (peekSavedGame()?.commands.length ? {} : null), startGame);
$('resume').addEventListener('click', () => {
    const data = loadSavedGame();
    if (!data) {
        notifyBrokenSave();
        return renderTitle();
    }
    beginGame(new LocalGameController(data, listeners));
});
$('online').addEventListener('click', () => online.open());
$('home').addEventListener('click', goHome);
$('result-home').addEventListener('click', goHome);
$('result-button').addEventListener('click', showResult);
$('again').addEventListener('click', () => {
    $('result').close();
    if (app.controller?.isOnline) return online.rematch();
    app.cpus = app.view.players.length - 1;
    app.level = app.controller.game.cpuLevel;
    startGame();
});
$('log-button').addEventListener('click', () => {
    $('log').innerHTML = [...app.log].reverse().map((line) => `<li>${escapeHtml(line)}</li>`).join('');
    openDialog($('log-dialog'));
});
for (const id of ['open-help-title', 'open-help-game']) $(id).addEventListener('click', () => {
    if (!app.controller?.isOnline) app.controller?.pause();
    openDialog($('help'));
});
$('help').addEventListener('close', () => {
    if (!app.controller?.isOnline && !$('screen-game').hidden) app.controller?.resume();
});
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', (event) => { if (event.target.closest('.close')) dialog.close(); });
document.addEventListener('visibilitychange', () => {
    if (app.controller?.isOnline || $('screen-game').hidden) return;
    if (document.hidden) app.controller?.pause();
    else app.controller?.resume();
});

preventZoom();
renderHelpPictures($('help'));
showTitle();
online.boot();
// 確かめるときに、ページの外から状態を見られるようにする
app.online = online;
window.__app = app;
registerServiceWorker();
