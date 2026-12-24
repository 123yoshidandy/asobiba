/**
 * 画面（タイトル・プレイ中・結果）と操作
 */

import Game, { LEVEL_LABELS, normalizeLevel, normalizeSize } from './game.js';
import { FACE_NAMES, FACES } from './cube.js';
import { CubeView, VIEWS, swipeMove } from './view3d.js';
import { recordClear, bestText } from './stats.js';
import { load, save, peekSaved, loadSaved, keep } from './storage.js';
import { createSeed } from './random.js';
import { guardStart, notifyBrokenSave } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';
import { renderHelpPictures } from './help-pictures.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

const TURN_MS = 190;
const SWIPE_PX = 18;

const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const settings = load('settings');
const app = {
    n: normalizeSize(settings?.n),
    level: normalizeLevel(settings?.level),
    game: null,
    queue: [],       // これから回す手（動きの途中で押された分）
    turning: false,
    session: 0,
    hinted: null,
    drag: null
};
const cube = new CubeView($('stage'));

const moveLabel = (move) => `${FACE_NAMES[move[0]]} ${move.endsWith('\'') ? '↺' : '↻'}`;
const sizeName = (n) => `${n}×${n}×${n}`;

function showScreen(name) {
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
}

function renderTitle() {
    for (const button of document.querySelectorAll('[data-size]')) button.setAttribute('aria-checked', String(Number(button.dataset.size) === app.n));
    for (const button of document.querySelectorAll('[data-level]')) button.setAttribute('aria-checked', String(button.dataset.level === app.level));
    $('record').textContent = bestText(load('stats'), app.n, app.level);
    const saved = peekSaved();
    $('resume').hidden = !saved;
    $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
}

function showTitle() {
    app.session += 1;
    app.game = null;
    closeDialogs();
    showScreen('title');
    renderTitle();
}

function enter(game) {
    app.session += 1;
    app.game = game;
    app.queue = [];
    app.turning = false;
    app.hinted = null;
    closeDialogs();
    showScreen('game');
    cube.view = { ...VIEWS.front };
    cube.layout(game.n);
    render();
}

const startGame = () => {
    const game = new Game({ n: app.n, level: app.level, seed: createSeed() });
    keep(game);
    enter(game);
};

function render() {
    const { game } = app;
    cube.paint(game.colors);
    $('moves').textContent = `${game.moves} 手`;
    $('mode').textContent = `${sizeName(game.n)}・${LEVEL_LABELS[game.level]}`;
    $('undo').disabled = !game.history.length || game.solved;
    $('hint-text').textContent = app.hinted ? `ヒント：${moveLabel(app.hinted.move)}（残り ${app.hinted.left} 手${game.n === 2 ? '' : 'で戻せる'}）` : '';
    for (const button of document.querySelectorAll('[data-move]')) button.classList.toggle('hinted', button.dataset.move === app.hinted?.move);
}

// 手は順に回す。動きを減らす設定では、すぐ置き換える
function turn(move) {
    if (!app.game || app.game.solved || app.queue.length > 8) return;
    app.queue.push(move);
    pump();
}

function pump() {
    if (app.turning || !app.queue.length) return;
    const { game, session } = app;
    const move = app.queue.shift();
    app.turning = true;
    app.hinted = null;
    music.play('place');
    const done = () => {
        if (app.session !== session) return;
        app.turning = false;
        game.applyCommand({ type: 'turn', move });
        keep(game);
        render();
        if (game.solved) finish();
        else pump();
    };
    if (reduceMotion.matches) done();
    else cube.animate(move, TURN_MS, done);
}

function undo() {
    if (app.turning || !app.game?.applyCommand({ type: 'undo' })) return;
    app.hinted = null;
    music.play('cancel');
    keep(app.game);
    render();
}

function hint() {
    const { game } = app;
    if (app.turning || !game || game.solved) return;
    const solution = game.solution();
    if (!solution.length) return;
    game.applyCommand({ type: 'hint' });
    app.hinted = { move: solution[0], left: solution.length };
    keep(game);
    render();
}

function finish() {
    const { game } = app;
    app.queue = [];
    const { stats, better } = recordClear(load('stats'), game);
    save('stats', stats);
    sendResult(game);
    music.play('win');
    const par = game.par();
    $('result-mode').textContent = `${sizeName(game.n)}・${LEVEL_LABELS[game.level]}`;
    $('result-main').textContent = `${game.moves} 手で完成`;
    $('result-par').textContent = [par === null ? '' : `最短は ${par} 手`, game.hints ? `ヒント ${game.hints} 回` : ''].filter(Boolean).join('・');
    $('result-best').textContent = better ? '最少の手数を更新しました' : bestText(stats, game.n, game.level);
    openDialog($('result'));
}

function openDialog(dialog) {
    if (!dialog.open) dialog.showModal();
}
function closeDialogs() {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

// ---- 操作 ----

$('turns').innerHTML = [false, true].map((back) => FACES.map((face) => {
    const move = back ? `${face}'` : face;
    return `<button type="button" class="turn" data-move="${move}" aria-label="${FACE_NAMES[face]}の面を${back ? '反時計回り' : '時計回り'}に回す">${FACE_NAMES[face]}<b>${back ? '↺' : '↻'}</b></button>`;
}).join('')).join('');
$('turns').addEventListener('click', (event) => {
    const button = event.target.closest('[data-move]');
    if (button) turn(button.dataset.move);
});

// ますをなぞると、その段を回す。外側をなぞると、立体の向きを変える
const stage = $('stage');
stage.addEventListener('pointerdown', (event) => {
    if (app.drag || event.button > 0) return;
    const sticker = event.target.closest('.sticker');
    app.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, index: sticker ? Number(sticker.dataset.index) : null, view: { ...cube.view } };
    try { stage.setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
    event.preventDefault();
});
stage.addEventListener('pointermove', (event) => {
    const { drag } = app;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.index === null) {
        cube.setView({ x: Math.max(-80, Math.min(80, drag.view.x - dy * 0.5)), y: drag.view.y + dx * 0.5 });
        return;
    }
    if (Math.hypot(dx, dy) < SWIPE_PX || app.turning) return;
    app.drag = null;
    const move = swipeMove(app.game.n, drag.index, dx, dy, cube.view);
    if (move === 'middle') toast('中の段は回せません。両側の面を回します');
    else turn(move);
});
for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, () => { app.drag = null; });

function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
}

const choose = (attr, apply) => document.querySelectorAll(`[data-${attr}]`).forEach((button) => button.addEventListener('click', () => {
    apply(button.dataset[attr]);
    save('settings', { n: app.n, level: app.level });
    renderTitle();
}));
choose('size', (value) => { app.n = normalizeSize(value); });
choose('level', (value) => { app.level = normalizeLevel(value); });

guardStart($('start'), () => (peekSaved()?.commands.length ? {} : null), startGame);
$('resume').addEventListener('click', () => {
    const game = loadSaved();
    if (!game) {
        notifyBrokenSave();
        return renderTitle();
    }
    enter(game);
});
$('home').addEventListener('click', showTitle);
$('undo').addEventListener('click', undo);
$('hint').addEventListener('click', hint);
$('flip').addEventListener('click', () => cube.setView(cube.view.y > 50 ? VIEWS.front : VIEWS.back));
$('again').addEventListener('click', () => { $('result').close(); app.n = app.game.n; app.level = app.game.level; startGame(); });
$('result-home').addEventListener('click', showTitle);
$('log-button').addEventListener('click', () => {
    const history = app.game?.history ?? [];
    $('log').innerHTML = history.map((move) => `<li>${moveLabel(move)}</li>`).reverse().join('');
    $('log').setAttribute('reversed', '');
    openDialog($('log-dialog'));
});
for (const id of ['open-help-title', 'open-help-game']) $(id).addEventListener('click', () => openDialog($('help')));
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', (event) => { if (event.target.closest('.close')) dialog.close(); });
window.addEventListener('resize', () => {
    if (!app.game) return;
    cube.layout(app.game.n);
    cube.paint(app.game.colors);
});

preventZoom();
renderHelpPictures($('help'));
showTitle();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = app;
registerServiceWorker();
