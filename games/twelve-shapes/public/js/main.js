/**
 * 画面（タイトル・プレイ中・結果）と操作。形は、下の一覧から引っぱって置くか、選んで枠を押して置く
 */

import Game, { LEVEL_LABELS, normalizeLevel, normalizeStage, stageCount, puzzleName } from './game.js';
import { PUZZLES } from './puzzles.js';
import { ORIENTATIONS, NAMES, COLORS, rotated, flipped } from './shapes.js';
import { createSearch } from './solver.js';
import { recordClear, bestText, firstOpen } from './stats.js';
import { load, save, peekSaved, loadSaved, keep } from './storage.js';
import { guardStart, notifyBrokenSave } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { renderHelpPictures } from './help-pictures.js';

const DRAG_PX = 8;

const $ = (id) => document.getElementById(id);
const settings = load('settings');
const level = normalizeLevel(settings?.level);
const app = {
    level,
    stage: normalizeStage(level, settings?.stage),
    game: null,
    facing: {},       // 形ごとの今の向き
    selected: null,
    drag: null,
    session: 0,
    search: 0,        // 調べている途中のヒントの番号（盤が変わったら捨てる）
    cell: 0
};

function showScreen(name) {
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
}

function renderTitle() {
    for (const button of document.querySelectorAll('[data-level]')) button.setAttribute('aria-checked', String(button.dataset.level === app.level));
    $('stage-name').textContent = puzzleName(PUZZLES[app.level][app.stage]);
    $('record').textContent = bestText(load('stats'), app.level, app.stage, stageCount(app.level));
    const saved = peekSaved();
    $('resume').hidden = !saved;
    $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
}

function stopWork() {
    app.session += 1;
    app.search += 1;
    endDrag();
}

function showTitle() {
    stopWork();
    app.game = null;
    closeDialogs();
    showScreen('title');
    renderTitle();
}

function enter(game) {
    stopWork();
    app.game = game;
    app.facing = Object.fromEntries(NAMES.map((name) => [name, game.placed[name]?.o ?? 0]));
    app.selected = [...game.puzzle.pieces].find((name) => !game.placed[name]) ?? null;
    closeDialogs();
    showScreen('game');
    say('');
    render();
}

function startGame() {
    const game = new Game({ level: app.level, stage: app.stage });
    keep(game);
    save('settings', { level: app.level, stage: app.stage });
    enter(game);
}

const say = (text) => { $('hint-text').textContent = text; };

// ---- 描画 ----

function shapeSvg(name, o, unit) {
    const cells = ORIENTATIONS[name][o];
    const w = Math.max(...cells.map((c) => c[0])) + 1;
    const h = Math.max(...cells.map((c) => c[1])) + 1;
    const rects = cells.map(([x, y]) => `<rect x="${x + 0.04}" y="${y + 0.04}" width="0.92" height="0.92" rx="0.14" fill="${COLORS[name]}"/>`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" width="${w * unit}" height="${h * unit}" aria-hidden="true">${rects}</svg>`;
}

function renderTray() {
    const { game } = app;
    $('tray').innerHTML = [...game.puzzle.pieces].map((name) => {
        const used = Boolean(game.placed[name]);
        return `<button type="button" class="piece" data-piece="${name}" aria-pressed="${app.selected === name && !used}" aria-label="${name}の形${used ? '（置いた）' : ''}"${used ? ' disabled' : ''}>${used ? '' : shapeSvg(name, app.facing[name], 9)}</button>`;
    }).join('');
}

function drawBoard(preview = null) {
    const { game } = app;
    if (!game) return;
    const rect = $('field').getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const { width, height } = game.puzzle;
    const cell = Math.floor(Math.min((rect.width - 6) / width, (rect.height - 6) / height, 56));
    app.cell = cell;
    const canvas = $('board');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${cell * width}px`;
    canvas.style.height = `${cell * height}px`;
    canvas.width = cell * width * dpr;
    canvas.height = cell * height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(cell * dpr, 0, 0, cell * dpr, 0, 0);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            ctx.fillStyle = game.holes.has(y * width + x) ? '#05060f' : '#2b3358';
            ctx.fillRect(x + 0.03, y + 0.03, 0.94, 0.94);
        }
    }
    for (const [name, place] of Object.entries(game.placed)) {
        if (name !== app.drag?.lifted) drawShape(ctx, name, place, 1);
    }
    if (preview) drawShape(ctx, preview.piece, preview, preview.ok ? 0.75 : 0.3);
}

// 同じ形の中のますは、つなげて塗る。左上に形の名前
function drawShape(ctx, name, { o, x, y }, alpha) {
    const cells = ORIENTATIONS[name][o];
    const has = new Set(cells.map((c) => c.join()));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = COLORS[name];
    for (const [cx, cy] of cells) {
        const l = has.has(`${cx - 1},${cy}`) ? 0 : 0.07;
        const r = has.has(`${cx + 1},${cy}`) ? 0 : 0.07;
        const t = has.has(`${cx},${cy - 1}`) ? 0 : 0.07;
        const b = has.has(`${cx},${cy + 1}`) ? 0 : 0.07;
        ctx.fillRect(x + cx + l, y + cy + t, 1 - l - r, 1 - t - b);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, .55)';
    ctx.font = 'bold 0.45px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, x + cells[0][0] + 0.5, y + cells[0][1] + 0.52);
    ctx.globalAlpha = 1;
}

function render() {
    const { game } = app;
    const done = Object.keys(game.placed).length;
    $('score').textContent = `${done} / ${game.puzzle.pieces.length} 片`;
    $('status').textContent = `${LEVEL_LABELS[game.level]}・${game.puzzle.width}×${game.puzzle.height}`;
    $('undo').disabled = !game.history.length || game.solved;
    $('clear').disabled = !done || game.solved;
    for (const id of ['rotate', 'flip']) $(id).disabled = !app.selected || Boolean(game.placed[app.selected]);
    $('hint').disabled = game.solved;
    renderTray();
    drawBoard();
}

// ---- 操作 ----

// 盤を変える操作。成功したら保存して描き直す
function act(command, sound) {
    const { game } = app;
    if (!game.applyCommand(command)) return false;
    app.search += 1;
    say('');
    music.play(sound);
    if (command.type === 'place' && app.selected === command.piece) {
        app.selected = [...game.puzzle.pieces].find((name) => !game.placed[name]) ?? null;
    }
    keep(game);
    render();
    if (game.solved) finish();
    return true;
}

function change(turnOf) {
    const name = app.selected;
    if (!name || app.game.placed[name]) return;
    app.facing[name] = turnOf(name, app.facing[name]);
    music.play('select');
    renderTray();
}

// 盤の上のます番号（外なら null）
function cellAt(event) {
    const rect = $('board').getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / app.cell);
    const y = Math.floor((event.clientY - rect.top) / app.cell);
    const { width, height } = app.game.puzzle;
    return x >= 0 && x < width && y >= 0 && y < height ? y * width + x : null;
}

// 引っぱっている形の、置き先の左上。一覧から出した形は、指に隠れないように上へずらす
function dropSpot(event, drag) {
    const rect = $('board').getBoundingClientRect();
    const px = (event.clientX - rect.left) / app.cell;
    const py = (event.clientY - rect.top) / app.cell;
    const cells = ORIENTATIONS[drag.piece][app.facing[drag.piece]];
    const w = Math.max(...cells.map((c) => c[0])) + 1;
    const h = Math.max(...cells.map((c) => c[1])) + 1;
    const lift = event.pointerType === 'touch' ? 1.5 : 0;
    const x = Math.round(px - (drag.grab ? drag.grab.x : w / 2));
    const y = Math.round(py - (drag.grab ? drag.grab.y : h / 2 + lift));
    const { width, height } = app.game.puzzle;
    const near = x + w > 0 && x < width && y + h > 0 && y < height;
    return { piece: drag.piece, o: app.facing[drag.piece], x, y, near, ok: Boolean(app.game.cellsFor(drag.piece, app.facing[drag.piece], x, y)) };
}

function startDrag(event, piece, from, at) {
    if (app.drag || event.button > 0 || app.game.solved) return;
    let grab = null;
    if (from === 'board') {
        const place = app.game.placed[piece];
        const rect = $('board').getBoundingClientRect();
        grab = { x: (event.clientX - rect.left) / app.cell - place.x, y: (event.clientY - rect.top) / app.cell - place.y };
    }
    app.drag = { id: event.pointerId, piece, from, at, grab, x: event.clientX, y: event.clientY, moved: false, lifted: null };
    event.preventDefault();
}

function endDrag() {
    app.drag = null;
    $('ghost').hidden = true;
}

window.addEventListener('pointermove', (event) => {
    const { drag } = app;
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_PX) return;
    if (!drag.moved) {
        drag.moved = true;
        app.search += 1;
        say('');
        if (drag.from === 'board') {
            app.facing[drag.piece] = app.game.placed[drag.piece].o;
            drag.lifted = drag.piece;
        }
    }
    const spot = dropSpot(event, drag);
    drawBoard(spot.near ? spot : null);
    const ghost = $('ghost');
    ghost.hidden = spot.near;
    if (!spot.near) {
        ghost.innerHTML = shapeSvg(drag.piece, app.facing[drag.piece], 22);
        ghost.style.left = `${event.clientX}px`;
        ghost.style.top = `${event.clientY}px`;
    }
});

window.addEventListener('pointerup', (event) => {
    const { drag } = app;
    if (!drag || drag.id !== event.pointerId) return;
    const spot = drag.moved ? dropSpot(event, drag) : null;
    endDrag();
    if (!app.game) return;
    if (spot) {
        // 枠の外で放したら、一覧に戻す
        if (spot.ok) act({ type: 'place', piece: spot.piece, o: spot.o, x: spot.x, y: spot.y }, 'place');
        else if (!spot.near && drag.from === 'board') {
            app.selected = drag.piece;
            act({ type: 'remove', piece: drag.piece }, 'cancel');
        } else {
            music.play('error');
            render();
        }
        return;
    }
    if (drag.from === 'board') {
        // 置いた形を押すと、一覧に戻して選ぶ
        app.facing[drag.piece] = app.game.placed[drag.piece].o;
        app.selected = drag.piece;
        act({ type: 'remove', piece: drag.piece }, 'cancel');
    } else if (app.selected === drag.piece) {
        change(rotated);
        render();
    } else {
        app.selected = drag.piece;
        music.play('select');
        render();
    }
});
window.addEventListener('pointercancel', (event) => {
    if (app.drag?.id !== event.pointerId) return;
    endDrag();
    drawBoard();
});

$('tray').addEventListener('pointerdown', (event) => {
    const button = event.target.closest('[data-piece]');
    if (button && !button.disabled) startDrag(event, button.dataset.piece, 'tray');
});
// 読み上げ・スイッチの操作（click の detail が 0）
$('tray').addEventListener('click', (event) => {
    const button = event.target.closest('[data-piece]');
    if (!button || event.detail !== 0) return;
    app.selected = button.dataset.piece;
    render();
});
$('board').addEventListener('pointerdown', (event) => {
    if (!app.game || app.game.solved) return;
    const at = cellAt(event);
    if (at === null) return;
    const piece = app.game.owners().get(at);
    if (piece) {
        startDrag(event, piece, 'board', at);
        return;
    }
    const name = app.selected;
    if (!name || app.game.placed[name]) return;
    const spot = app.game.fitAt(name, app.facing[name], at);
    if (spot) act({ type: 'place', piece: name, o: app.facing[name], ...spot }, 'place');
    else {
        music.play('error');
        say('ここには置けません。回すか、裏返してみてください');
    }
});

// 解けるかを少しずつ調べて、次の1つを置く
function hint() {
    const { game } = app;
    if (!game || game.solved) return;
    app.search += 1;
    const id = app.search;
    const search = createSearch(...game.searchArgs());
    say('調べています…');
    const step = () => {
        if (app.search !== id || app.game !== game) return;
        const until = performance.now() + 25;
        let result = search.step(2000);
        while (result.status === 'more' && performance.now() < until) result = search.step(2000);
        if (result.status === 'more') return setTimeout(step, 0);
        if (result.status === 'found') {
            const next = result.solution[0];
            game.applyCommand({ type: 'hint' });
            app.facing[next.piece] = next.o;
            app.selected = next.piece;
            act({ type: 'place', ...next }, 'gain');
            say(`ヒント：${next.piece}の形を置きました`);
        } else {
            say(result.status === 'none' ? '今の置き方では完成できません。形を外してみてください' : '調べきれません。形を外してから試してください');
        }
    };
    setTimeout(step, 30);
}

function finish() {
    const { game } = app;
    const { stats, better } = recordClear(load('stats'), game);
    save('stats', stats);
    sendResult(game);
    music.play('win');
    $('result-mode').textContent = `${LEVEL_LABELS[game.level]}・${puzzleName(game.puzzle)}`;
    $('result-par').textContent = game.hints ? `ヒント ${game.hints} 回` : 'ヒントなし';
    $('result-best').textContent = better ? 'はじめてヒントなしで完成しました' : bestText(stats, game.level, game.stage, stageCount(game.level));
    $('next').hidden = game.stage + 1 >= stageCount(game.level);
    openDialog($('result'));
}

function openDialog(dialog) {
    if (!dialog.open) dialog.showModal();
}
function closeDialogs() {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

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
$('rotate').addEventListener('click', () => change(rotated));
$('flip').addEventListener('click', () => change(flipped));
$('undo').addEventListener('click', () => act({ type: 'undo' }, 'cancel'));
$('clear').addEventListener('click', () => act({ type: 'clear' }, 'cancel'));
$('hint').addEventListener('click', hint);
$('again').addEventListener('click', () => { app.level = app.game.level; app.stage = app.game.stage; startGame(); });
$('next').addEventListener('click', () => { app.level = app.game.level; app.stage = app.game.stage + 1; startGame(); });
$('result-home').addEventListener('click', showTitle);
// 結果の窓は Esc や「戻る」で閉じない（開き直すボタンがない）
$('result').addEventListener('cancel', (event) => event.preventDefault());
for (const id of ['open-help-title', 'open-help-game']) $(id).addEventListener('click', () => openDialog($('help')));
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', (event) => { if (event.target.closest('.close')) dialog.close(); });
new ResizeObserver(() => drawBoard()).observe($('field'));

preventZoom();
showTitle();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = app;
registerServiceWorker();

// 遊び方の図
renderHelpPictures(document.getElementById('help'));
