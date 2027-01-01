/**
 * ブロック詰めの画面（タイトル・盤・結果）と操作
 *
 * 置き方は2通り。下の形を指で引っぱって盤に置く（形は指より上に浮かせて、指で隠れないようにする）か、形を押して選んでから盤のマスを押す
 * 途中のゲームは、置くたびに保存し、タイトルの「続きから」で戻る
 */

import { SIZE, SHAPES, DIFFICULTIES, normalizeDifficulty, createGame, applyCommand, canPlace, fits, placeOn, restore, replay } from './game.js';
import { normalizeStats, recordGame, bestText, formatScore } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { createSeed } from './random.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { music } from './music.js';
import { renderHelpPictures } from './help-pictures.js';
import { sendResult } from './send-result.js';
import { setupOnline } from './online.js';

const $ = (id) => document.getElementById(id);
const RESULT_DELAY_MS = 900;
const DRAG_START = 8; // これより動いたら、引っぱり始め

let game = null;
let stats = normalizeStats(load('stats'));
let unsaved = false; // 成績を書けなかった端末では、読み直さずに画面の値へ足していく
let difficulty = normalizeDifficulty(load('difficulty'));
let selected = null; // 押して選んだ形の場所（0〜2）
let drag = null;     // { slot, pointer, x, y, moved, at, wasSelected }
let resultTimer = 0;
let race = null;    // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）

const boardCells = Array.from({ length: SIZE * SIZE }, (_, i) => {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.dataset.cell = i;
    $('board').append(cell);
    return cell;
});

function pieceElement(id) {
    const shape = SHAPES[id];
    const piece = document.createElement('div');
    piece.className = 'piece';
    piece.style.setProperty('--w', shape.width);
    piece.style.setProperty('--h', shape.height);
    for (const [r, c] of shape.cells) {
        const block = document.createElement('i');
        block.className = `block c${shape.family % 6}`;
        block.style.gridArea = `${r + 1} / ${c + 1}`;
        piece.append(block);
    }
    return piece;
}

// preview は { slot, row, col }（置けるときだけ）
function paint(preview = null) {
    if (!game) return;
    let shown = null;
    if (preview) shown = placeOn(game.board, game.tray[preview.slot], preview.row, preview.col);
    const ghost = new Set(preview ? SHAPES[game.tray[preview.slot]].cells.map(([r, c]) => (preview.row + r) * SIZE + preview.col + c) : []);
    boardCells.forEach((cell, i) => {
        const value = game.board[i];
        const clearing = Boolean(shown) && (shown.rows.includes(Math.floor(i / SIZE)) || shown.cols.includes(i % SIZE));
        cell.className = `cell${value ? ` block c${(value - 1) % 6}` : ''}${ghost.has(i) ? ' ghost' : ''}${clearing ? ' clearing' : ''}`;
    });
    $('score').textContent = formatScore(game.score);
    $('sub').textContent = game.combo > 1 ? `${game.combo}回続けて消した` : `消した列 ${game.lines}`;
}

function paintTray() {
    document.querySelectorAll('.slot').forEach((slot) => {
        const index = Number(slot.dataset.slot);
        const id = game.tray[index];
        slot.replaceChildren(...(id === null ? [] : [pieceElement(id)]));
        const usable = id !== null && fits(game.board, id);
        slot.disabled = id === null;
        slot.classList.toggle('blocked', id !== null && !usable);
        slot.classList.toggle('selected', selected === index && id !== null);
        slot.setAttribute('aria-pressed', String(selected === index));
        slot.setAttribute('aria-label', id === null ? '置き終えた場所' : `形 ${index + 1}（${SHAPES[id].cells.length}マス${usable ? '' : '・置ける所がありません'}）`);
    });
}

let toastTimer = 0;
function toast(text) {
    const box = $('toast');
    box.textContent = text;
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), 1500);
}

function place(slot, row, col) {
    if (race && !race.canPlay()) return false;
    const events = [];
    if (!applyCommand(game, { type: 'place', slot, row, col }, (e) => events.push(e))) return false;
    selected = null;
    const done = events[0];
    const n = done.rows.length + done.cols.length;
    music.play(n ? 'gain' : 'place');
    if (n) toast(`${n}列消した　+${done.gain}`);
    if (race) {
        // オンラインは、ひとりの記録・保存に数えない。記録は race が送る
        race.changed();
        if (game.phase === 'over') toast('ほかの人を待っています');
    } else if (game.phase === 'over') finish();
    else saveResume('save', { v: game.v, seed: game.seed, difficulty: game.difficulty, log: game.log, score: game.score });
    paint();
    paintTray();
    if (n) {
        const flash = (i) => done.rows.includes(Math.floor(i / SIZE)) || done.cols.includes(i % SIZE);
        boardCells.forEach((cell, i) => flash(i) && cell.classList.add('flash'));
    }
    return true;
}

function finish() {
    saveResume('save', null);
    // 成績はほかのタブも同じ鍵に書くので、足す直前に読み直して、この1局の分だけを足す
    if (!unsaved) stats = normalizeStats(load('stats'));
    const { best } = recordGame(stats, game);
    save('stats', stats);
    unsaved = JSON.stringify(load('stats')) !== JSON.stringify(stats);
    sendResult(game);
    const over = game;
    resultTimer = setTimeout(() => {
        if (game !== over || $('screen-game').hidden) return;
        music.play('lose');
        $('result-main').textContent = `${formatScore(over.score)} 点`;
        $('result-list').innerHTML = `<dt>難しさ</dt><dd>${DIFFICULTIES.find(d => d.id === over.difficulty).label}</dd><dt>置いた数</dt><dd>${over.placed}</dd><dt>消した列</dt><dd>${over.lines}</dd>`;
        $('result-best').textContent = best ? '自己ベストを更新しました' : bestText(stats, over.difficulty);
        openDialog($('result'));
    }, RESULT_DELAY_MS);
}

// ---------- 画面 ----------

function openDialog(dialog) {
    if (dialog.open) return;
    try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
}

function showScreen(name) {
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
}

function showTitle() {
    clearTimeout(resultTimer);
    cancelDrag();
    game = null;
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    showScreen('title');
    const saved = restore(load('save'));
    $('resume').hidden = !saved;
    $('resume').textContent = saved ? `続きから（${formatScore(saved.score)} 点）` : '続きから';
    $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
    paintDifficulty();
}

function paintDifficulty() {
    for (const button of $('difficulty').querySelectorAll('button')) button.setAttribute('aria-checked', String(button.dataset.id === difficulty));
    $('mode-note').textContent = DIFFICULTIES.find(d => d.id === difficulty).note;
    $('record').textContent = bestText(stats, difficulty);
}

function begin(next) {
    clearTimeout(resultTimer);
    game = next;
    selected = null;
    showScreen('game');
    if (!race) saveResume('save', { v: game.v, seed: game.seed, difficulty: game.difficulty, log: game.log, score: game.score });
    paint();
    paintTray();
}

// ---------- オンライン（同じ並びの形で競う） ----------

const online = {
    onlineLeave: null, // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
    toast,
    closeDialogs: () => document.querySelectorAll('dialog[open]').forEach(d => d.close()),
    beginOnline(next, session) {
        race = session;
        this.closeDialogs();
        cancelDrag();
        begin(next);
    },
    endOnline() {
        race = null;
        showTitle();
    }
};

// ---------- 引っぱる ----------

const cellSize = () => $('board').getBoundingClientRect().width / SIZE;

// 指の位置から、浮かせた形の左上と、盤のマス。指（マウスは少し）より上に浮かせる
function hover(x, y, touch) {
    const shape = SHAPES[game.tray[drag.slot]];
    const size = cellSize();
    const rect = $('board').getBoundingClientRect();
    const left = x - (shape.width * size) / 2;
    const top = y - shape.height * size - (touch ? size * 1.4 : size * 0.4);
    const row = Math.round((top - rect.top) / size);
    const col = Math.round((left - rect.left) / size);
    return { left, top, size, row, col, ok: canPlace(game.board, game.tray[drag.slot], row, col) };
}

function cancelDrag() {
    drag = null;
    $('floating').hidden = true;
}

function onSlotDown(event) {
    const slot = Number(event.currentTarget.dataset.slot);
    if (!game || game.phase !== 'play' || game.tray[slot] === null || drag || event.button > 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag = { slot, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false, at: null };
}

function onSlotMove(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START) return;
    const floating = $('floating');
    if (!drag.moved) {
        drag.moved = true;
        selected = null;
        paintTray();
        floating.replaceChildren(pieceElement(game.tray[drag.slot]));
        floating.hidden = false;
        music.play('select');
    }
    const at = hover(event.clientX, event.clientY, event.pointerType !== 'mouse');
    drag.at = at;
    floating.style.setProperty('--cell', `${at.size}px`);
    floating.style.transform = `translate(${at.left}px, ${at.top}px)`;
    paint(at.ok ? { slot: drag.slot, row: at.row, col: at.col } : null);
}

function onSlotUp(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { slot, moved, at } = drag;
    cancelDrag();
    if (!moved) {
        selected = selected === slot ? null : slot;
        music.play('select');
        paintTray();
    } else if (!at?.ok || !place(slot, at.row, at.col)) {
        music.play('cancel');
        paint();
    }
}

// 選んだ形を、押したマスが中ほどになる所へ置く。そこに置けなければ、押したマスに形のどこかが重なる置き方を探す
function onBoardClick(event) {
    const cell = event.target.closest('[data-cell]');
    if (!game || game.phase !== 'play' || !cell) return;
    if (selected === null || game.tray[selected] === null) {
        toast('先に下の形を選びます');
        return;
    }
    const index = Number(cell.dataset.cell);
    const row = Math.floor(index / SIZE);
    const col = index % SIZE;
    const id = game.tray[selected];
    const shape = SHAPES[id];
    const middle = [row - Math.floor((shape.height - 1) / 2), col - Math.floor((shape.width - 1) / 2)];
    const spot = [middle, ...shape.cells.map(([r, c]) => [row - r, col - c])].find(([r, c]) => canPlace(game.board, id, r, c));
    if (spot) place(selected, ...spot);
    else {
        music.play('error');
        toast('そこには置けません');
    }
}

// ---------- 起動 ----------

preventZoom();

for (const { id, label } of DIFFICULTIES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'seg';
    button.setAttribute('role', 'radio');
    button.dataset.id = id;
    button.textContent = label;
    button.addEventListener('click', () => {
        difficulty = id;
        save('difficulty', id);
        paintDifficulty();
    });
    $('difficulty').append(button);
}

for (const slot of document.querySelectorAll('.slot')) {
    slot.addEventListener('pointerdown', onSlotDown);
    slot.addEventListener('pointermove', onSlotMove);
    slot.addEventListener('pointerup', onSlotUp);
    slot.addEventListener('pointercancel', (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        cancelDrag();
        paint();
    });
}
$('board').addEventListener('click', onBoardClick);

guardStart($('start'), () => (restore(load('save')) ? {} : null), () => begin(createGame(createSeed(), difficulty)));
$('resume').addEventListener('click', () => {
    const saved = restore(load('save'));
    if (saved) begin(saved);
    else showTitle();
});
$('home').addEventListener('click', () => (race && online.onlineLeave ? online.onlineLeave() : showTitle()));
$('again').addEventListener('click', () => {
    $('result').close();
    begin(createGame(createSeed(), game?.difficulty ?? difficulty));
});
$('result-home').addEventListener('click', showTitle);
// 結果の窓は閉じさせない（閉じると「もう一度」に戻れない）
$('result').addEventListener('cancel', (e) => e.preventDefault());
for (const id of ['open-help-title', 'open-help-game']) $(id).addEventListener('click', () => openDialog($('help')));
$('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });

renderHelpPictures(document.getElementById('help'));
showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
window.__app = {
    get game() { return game; },
    debugPlace: (slot, row, col) => place(slot, row, col),
    debugReplay: () => replay(game.seed, game.difficulty, game.log)
};

// __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
window.__app.online = setupOnline(online);

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
