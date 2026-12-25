/**
 * 画面（タイトル・プレイ中・結果）と操作
 */

import Game, { LEVEL_LABELS, DIR_LABELS, normalizeLevel, normalizeStage, stageCount } from './game.js';
import { draw } from './view.js';
import { renderHelpPictures } from './help-pictures.js';
import { recordClear, bestText, firstOpen } from './stats.js';
import { load, save, peekSaved, loadSaved, keep } from './storage.js';
import { guardStart, notifyBrokenSave } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

const ROLL_MS = 160;
const FALL_MS = 420;
const SWIPE_PX = 22;

const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const settings = load('settings');
const level = normalizeLevel(settings?.level);
const app = {
    level,
    stage: normalizeStage(level, settings?.stage),
    game: null,
    queue: [],       // 動きの途中で押された向き
    anim: null,
    session: 0,
    hinted: null,
    drag: null
};

function showScreen(name) {
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
}

function renderTitle() {
    for (const button of document.querySelectorAll('[data-level]')) button.setAttribute('aria-checked', String(button.dataset.level === app.level));
    const total = stageCount(app.level);
    $('stage-name').textContent = `面 ${app.stage + 1} / ${total}`;
    $('record').textContent = bestText(load('stats'), app.level, app.stage, total);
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
    app.anim = null;
    app.hinted = null;
    closeDialogs();
    showScreen('game');
    render();
}

function startGame() {
    const game = new Game({ level: app.level, stage: app.stage });
    keep(game);
    save('settings', { level: app.level, stage: app.stage });
    enter(game);
}

const paint = () => { if (app.game) draw($('board'), $('field'), app.game.board, app.game.state, app.anim); };

function render() {
    const { game } = app;
    $('score').textContent = `${game.moves} 手`;
    $('status').textContent = `${LEVEL_LABELS[game.level]} 面${game.stage + 1}・最短${game.par}`;
    $('undo').disabled = !game.history.length || game.solved;
    $('restart').disabled = (!game.history.length && !game.falls) || game.solved;
    for (const button of document.querySelectorAll('[data-dir]')) button.classList.toggle('recommended', button.dataset.dir === app.hinted?.dir);
    $('hint-text').textContent = app.hinted ? app.hinted.text : '';
    paint();
}

// 動きを1つ見せて、終わったら done を呼ぶ
function animate(duration, frameOf, done) {
    const { session } = app;
    if (reduceMotion.matches) return done();
    const start = performance.now();
    const frame = (now) => {
        if (app.session !== session) return;
        const t = Math.min(1, (now - start) / duration);
        app.anim = frameOf(t);
        paint();
        if (t < 1) requestAnimationFrame(frame);
        else done();
    };
    app.anim = frameOf(0);
    requestAnimationFrame(frame);
}

function press(dir) {
    if (!app.game || app.game.solved || app.queue.length > 3) return;
    app.queue.push(dir);
    pump();
}

function pump() {
    if (app.anim || !app.queue.length) return;
    const { game } = app;
    const dir = app.queue.shift();
    const result = game.applyCommand({ type: 'move', dir });
    if (!result) return;
    app.hinted = null;
    keep(game);
    // 抜けた手で記録する（転がる動きの途中でホームに戻っても残る）
    if (game.solved) app.record = record(game);
    const { from, to } = result;
    const rollFrame = (t) => ({ state: from, dir, angle: t * Math.PI / 2, bridges: from.bridges });
    const settle = () => {
        app.anim = null;
        render();
        if (game.solved) finish();
        else pump();
    };
    music.play('place');
    animate(ROLL_MS, rollFrame, () => {
        if (result.fell) {
            app.queue = [];
            music.play('error');
            app.hinted = { text: '落ちました。転がす前の位置に戻ります' };
            animate(FALL_MS, (t) => ({ state: to, drop: t * 3, alpha: 1 - t, bridges: to.bridges }), settle);
        } else if (game.solved) {
            animate(FALL_MS, (t) => ({ state: to, drop: t * 2, alpha: 1 - t, bridges: to.bridges }), () => {
                app.anim = { hidden: true, bridges: to.bridges };
                paint();
                finish();
            });
        } else {
            if (from.bridges !== to.bridges) music.play('select');
            settle();
        }
    });
}

function command(type) {
    const { game } = app;
    if (app.anim || !game || !game.applyCommand({ type })) return;
    app.hinted = null;
    app.queue = [];
    music.play('cancel');
    keep(game);
    render();
}

function hint() {
    const { game } = app;
    if (app.anim || !game || game.solved) return;
    const solution = game.solution();
    if (!solution) {
        app.hinted = { text: 'ここからは入れられません。戻してください' };
    } else {
        game.applyCommand({ type: 'hint' });
        keep(game);
        app.hinted = { dir: solution[0], text: `ヒント：${DIR_LABELS[solution[0]]}へ（残り ${solution.length} 手）` };
    }
    render();
}

function record(game) {
    const result = recordClear(load('stats'), game);
    save('stats', result.stats);
    sendResult(game);
    return result;
}

function finish() {
    const { game } = app;
    app.queue = [];
    const { stats, better } = app.record;
    music.play('win');
    $('result-mode').textContent = `${LEVEL_LABELS[game.level]}・面 ${game.stage + 1}`;
    $('result-main').textContent = `${game.moves} 手`;
    $('result-par').textContent = [`最短は ${game.par} 手`, game.falls ? `落ちた ${game.falls} 回` : '', game.hints ? `ヒント ${game.hints} 回` : ''].filter(Boolean).join('・');
    $('result-best').textContent = better ? '最少の手数を更新しました' : bestText(stats, game.level, game.stage, stageCount(game.level));
    $('next').hidden = game.stage + 1 >= stageCount(game.level);
    openDialog($('result'));
}

function openDialog(dialog) {
    if (!dialog.open) dialog.showModal();
}
function closeDialogs() {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

// ---- 操作 ----

for (const button of document.querySelectorAll('[data-dir]')) button.addEventListener('click', () => press(button.dataset.dir));

const field = $('field');
field.addEventListener('pointerdown', (event) => {
    if (app.drag || event.button > 0) return;
    app.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    try { field.setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
    event.preventDefault();
});
field.addEventListener('pointermove', (event) => {
    const { drag } = app;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    app.drag = null;
    press(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'L' : 'R') : (dy < 0 ? 'U' : 'D'));
});
for (const type of ['pointerup', 'pointercancel']) field.addEventListener(type, () => { app.drag = null; });

for (const button of document.querySelectorAll('[data-level]')) {
    button.addEventListener('click', () => {
        app.level = normalizeLevel(button.dataset.level);
        app.stage = firstOpen(load('stats'), app.level, stageCount(app.level));
        save('settings', { level: app.level, stage: app.stage });
        renderTitle();
    });
}
for (const [id, step] of [['stage-prev', -1], ['stage-next', 1]]) {
    $(id).addEventListener('click', () => {
        const total = stageCount(app.level);
        app.stage = (app.stage + step + total) % total;
        save('settings', { level: app.level, stage: app.stage });
        renderTitle();
    });
}

guardStart($('start'), () => (peekSaved()?.commands.length ? {} : null), startGame);
$('resume').addEventListener('click', () => {
    const game = loadSaved();
    if (!game) {
        notifyBrokenSave();
        return renderTitle();
    }
    app.level = game.level;
    app.stage = game.stage;
    enter(game);
});
$('home').addEventListener('click', showTitle);
$('undo').addEventListener('click', () => command('undo'));
$('restart').addEventListener('click', () => command('restart'));
$('hint').addEventListener('click', hint);
$('again').addEventListener('click', () => { app.level = app.game.level; app.stage = app.game.stage; startGame(); });
$('next').addEventListener('click', () => { app.level = app.game.level; app.stage = app.game.stage + 1; startGame(); });
$('result-home').addEventListener('click', showTitle);
// 結果の窓は閉じさせない（閉じると「もう一度」に戻れない）
$('result').addEventListener('cancel', (e) => e.preventDefault());
for (const id of ['open-help-title', 'open-help-game']) $(id).addEventListener('click', () => openDialog($('help')));
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', (event) => { if (event.target.closest('.close')) dialog.close(); });
new ResizeObserver(paint).observe(field);

preventZoom();
renderHelpPictures($('help'));
showTitle();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = app;
registerServiceWorker();
