/**
 * スライドパズルの画面
 * タイルを押す（または、空きマスのほうへスワイプする）と、タイルが空きマスへすべる
 * 空きマスと同じ行か列のタイルを押すと、間のタイルもいっしょにすべる
 * 位置が合っているタイルには、角に緑の印が付く。盤の下に、手数と、合っているタイルの数を出す
 * 動きは CSS の transition。OS の「視差効果を減らす」では、動かさずに入れ替える
 */

import { injectStyle, el, observeSize, cellAt } from '../common/dom.js';
import { tilesAfter, chainMoves } from './logic.js';
import { ringAfter, codeOf } from './ring.js';
import { artUrl, ART_NAMES } from './art.js';
// storage.js は game.js を読むので輪になる。頭を付けて、直接読み書きする

const TAP_DISTANCE = 10;
const NUMBERS_KEY = 'sliding-puzzle.numbers'; // 絵のタイルに番号を出すか
// このファイルはサーバーも読むので、画面用の safe-storage.js は使わない。保存できない端末では、その場だけ切り替わる
const loadNumbers = () => { try { return localStorage.getItem(NUMBERS_KEY) !== 'false'; } catch { return true; } };
const saveNumbers = (on) => { try { localStorage.setItem(NUMBERS_KEY, String(on)); } catch { /* 保存できなくても遊べる */ } };

const CSS = `
.sliding-puzzle { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.sliding-puzzle .field { flex: none; box-sizing: content-box; padding: calc(var(--cs) * .08); border-radius: calc(var(--cs) * .2); background: linear-gradient(160deg, #46586b, #2f3e4e); box-shadow: 0 3px 0 #1f2a36, 0 8px 18px rgba(20, 30, 45, .28); touch-action: none; user-select: none; -webkit-user-select: none; cursor: pointer; }
.sliding-puzzle .grid { position: relative; width: calc(var(--cs) * var(--n)); height: calc(var(--cs) * var(--n)); }
.sliding-puzzle .slot, .sliding-puzzle .tile { position: absolute; left: 0; top: 0; width: var(--cs); height: var(--cs); }
.sliding-puzzle .slot { transform: translate(calc(var(--x) * var(--cs)), calc(var(--y) * var(--cs))); }
.sliding-puzzle .slot::before { content: ''; position: absolute; inset: calc(var(--cs) * .04); border-radius: calc(var(--cs) * .14); background: rgba(10, 18, 28, .34); box-shadow: inset 0 2px 4px rgba(0, 0, 0, .35); }
.sliding-puzzle .tile { transform: translate(calc(var(--x) * var(--cs)), calc(var(--y) * var(--cs))); transition: transform .17s cubic-bezier(.3, .7, .3, 1); will-change: transform; }
.sliding-puzzle .face { position: absolute; inset: calc(var(--cs) * .04); display: flex; align-items: center; justify-content: center; border-radius: calc(var(--cs) * .14); font-size: calc(var(--cs) * .42); font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; color: #1d2b36; text-shadow: 0 1px 0 rgba(255, 255, 255, .55); background: linear-gradient(150deg, hsl(var(--hue) 80% 86%), hsl(var(--hue) 68% 70%)); border: 1px solid hsl(var(--hue) 45% 42%); box-shadow: 0 calc(var(--cs) * .035) 0 hsl(var(--hue) 40% 36%), inset 0 1px 0 rgba(255, 255, 255, .65); transition: box-shadow .15s, filter .15s; }
.sliding-puzzle .face::before { content: ''; position: absolute; left: 12%; right: 12%; top: 7%; height: 22%; border-radius: 999px; background: linear-gradient(rgba(255, 255, 255, .5), rgba(255, 255, 255, 0)); pointer-events: none; }
.sliding-puzzle .face::after { content: ''; position: absolute; right: 9%; top: 9%; width: 11%; height: 11%; border-radius: 50%; background: #2f9e6b; opacity: 0; transition: opacity .2s; }
.sliding-puzzle .tile.home .face::after { opacity: 1; }
.sliding-puzzle .tile.recommended .face { box-shadow: 0 0 0 calc(var(--cs) * .05) var(--hint), 0 0 calc(var(--cs) * .25) var(--hint), 0 calc(var(--cs) * .035) 0 hsl(var(--hue) 40% 36%); filter: brightness(1.06); animation: sliding-puzzle-glow 1s ease-in-out infinite alternate; }
.sliding-puzzle .tile.nope .face { animation: sliding-puzzle-nope .22s ease-in-out; }
.sliding-puzzle.solved .tile .face { animation: sliding-puzzle-wave .7s ease-in-out both; animation-delay: calc(var(--order) * .045s); }
.sliding-puzzle.solved .field { box-shadow: 0 3px 0 #1f2a36, 0 0 0 3px var(--accent-strong), 0 8px 22px rgba(20, 30, 45, .3); }
.sliding-puzzle .count { flex: none; margin: 0; height: 24px; line-height: 24px; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sliding-puzzle .count b { color: var(--ink); font-size: 18px; }
.sliding-puzzle .count.solved { color: var(--accent-strong); font-weight: 700; }
@keyframes sliding-puzzle-glow { from { filter: brightness(1); } to { filter: brightness(1.14); } }
@keyframes sliding-puzzle-nope { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-4%); } 75% { transform: translateX(4%); } }
@keyframes sliding-puzzle-wave { 0%, 100% { transform: translateY(0); } 40% { transform: translateY(-12%); } }
.sliding-puzzle.picture .face { background: var(--art) calc(var(--cs) * (var(--col) * -1 - .04)) calc(var(--cs) * (var(--row) * -1 - .04)) / calc(var(--cs) * var(--n)) calc(var(--cs) * var(--n)) no-repeat; border-color: rgba(10, 18, 28, .55); box-shadow: 0 calc(var(--cs) * .035) 0 rgba(10, 18, 28, .5); text-shadow: none; }
.sliding-puzzle.picture .face::before { display: none; }
.sliding-puzzle.picture .face span { position: absolute; left: 6%; top: 6%; min-width: 1.5em; padding: 1px 2px; border-radius: 4px; background: rgba(255, 255, 255, .85); font-size: max(9px, calc(var(--cs) * .19)); text-align: center; }
.sliding-puzzle.picture:not(.numbers) .face span { display: none; }
.sliding-puzzle.picture .face::after { box-shadow: 0 0 0 1.5px #fff; }
.sliding-puzzle.picture .tile.recommended .face { box-shadow: 0 0 0 calc(var(--cs) * .06) var(--hint), 0 0 calc(var(--cs) * .25) var(--hint); }
.sliding-puzzle.picture .tile.last { visibility: hidden; }
.sliding-puzzle.picture.solved .tile.last { visibility: visible; }
.sliding-puzzle.picture.solved .face span, .sliding-puzzle.picture.solved .face::after { display: none; }
.sliding-puzzle .foot { flex: none; display: flex; align-items: center; justify-content: center; gap: 10px; max-width: 100%; }
.sliding-puzzle .sample { flex: none; width: 56px; height: 56px; border-radius: 6px; background: var(--art) center / cover; }
.sliding-puzzle.picture .count { font-size: 13px; }
.sliding-puzzle .numbering { flex: none; min-height: 36px; padding: 4px 10px; font-size: 13px; }
@media (prefers-reduced-motion: reduce) {
    .sliding-puzzle .tile { transition: none; }
    .sliding-puzzle .face { transition: none; }
    .sliding-puzzle .tile.recommended .face { animation: none; }
    .sliding-puzzle .tile.nope .face { animation: none; }
    .sliding-puzzle.solved .tile .face { animation: none; }
}
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('sliding-puzzle', CSS);
    const n = puzzle.size;
    let state = initial;
    let decoration = {};
    const ring = Boolean(puzzle.ring);
    const after = (moves) => (ring ? ringAfter(puzzle, moves) : tilesAfter(puzzle, moves)) ?? puzzle.tiles;
    let tiles = after(state?.moves);
    let down = null;

    const art = Number.isInteger(puzzle.art) && ART_NAMES[puzzle.art] ? puzzle.art : null; // 絵で並べるときの絵の番号
    const root = el('div', { class: art === null ? 'sliding-puzzle' : 'sliding-puzzle picture' });
    if (art !== null) root.style.setProperty('--art', artUrl(art));
    const field = el('div', { class: 'field', role: 'group', 'aria-label': '盤面' });
    const grid = el('div', { class: 'grid' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    field.append(grid);
    root.append(field);
    // 絵のときは、見本と「番号」の切り替えを、手数の行に並べる
    let numbers = art !== null && loadNumbers();
    let numberButton = null;
    if (!readOnly && art !== null) {
        numberButton = el('button', { type: 'button', class: 'numbering secondary' });
        const showNumbers = () => {
            root.classList.toggle('numbers', numbers);
            numberButton.setAttribute('aria-pressed', String(numbers));
            numberButton.textContent = numbers ? '番号 あり' : '番号 なし';
        };
        numberButton.addEventListener('click', () => {
            numbers = !numbers;
            saveNumbers(numbers);
            showNumbers();
        });
        showNumbers();
        root.append(el('div', { class: 'foot' }, [el('div', { class: 'sample', role: 'img', 'aria-label': `見本：${ART_NAMES[art]}` }), count, numberButton]));
    } else if (!readOnly) root.append(count);
    if (readOnly) root.classList.toggle('numbers', numbers);
    container.replaceChildren(root);
    root.style.setProperty('--n', n);
    field.style.setProperty('--n', n);

    // 動かないマスの凹みと、タイル（数字ごとに1つ。位置は --x --y）
    for (let cell = 0; cell < n * n; cell++) {
        const slot = el('div', { class: 'slot' });
        slot.style.setProperty('--x', cell % n);
        slot.style.setProperty('--y', Math.floor(cell / n));
        grid.append(slot);
    }
    const nodes = new Map();
    // 絵のときは、空きマスの分の1枚も作り、そろったら見せる
    for (let value = 1; value < n * n + (art === null && !ring ? 0 : 1); value++) {
        const goal = value - 1;
        const hue = Math.round(((Math.floor(goal / n) + (goal % n)) / (2 * n - 2)) * 290 + 20);
        const face = art === null ? el('div', { class: 'face', text: String(value) }) : el('div', { class: 'face' }, [el('span', { text: String(value) })]);
        const tile = el('div', { class: 'tile', 'data-tile': value }, [face]);
        tile.style.setProperty('--col', goal % n);
        tile.style.setProperty('--row', Math.floor(goal / n));
        if (value === n * n && !ring) {
            tile.classList.add('last');
            tile.style.setProperty('--x', n - 1);
            tile.style.setProperty('--y', n - 1);
            grid.append(tile);
            continue;
        }
        tile.style.setProperty('--hue', hue);
        tile.style.setProperty('--order', goal);
        nodes.set(value, tile);
        grid.append(tile);
    }

    const stopObserving = observeSize(container, ({ width, height }) => {
        // 盤の下の表示（24px）とすきま（10px）を引いた残りに収める。画面の端にぴったりつかないよう、左右に少しあける（遊び方の図は、入れ物いっぱいに描く）
        const room = readOnly ? height : height - (art === null ? 34 : 66);
        const side = Math.floor(Math.min(readOnly ? width : width - 16, room, 86 * n));
        const cs = side / (n + 0.16);
        root.style.setProperty('--cs', `${cs.toFixed(2)}px`);
        field.style.setProperty('--cs', `${cs.toFixed(2)}px`);
    });

    const paint = () => {
        tiles = after(state?.moves);
        const highlight = new Set(decoration.highlight ?? []);
        let home = 0;
        tiles.forEach((value, cell) => {
            if (!value) return;
            const tile = nodes.get(value);
            // 端から反対側へ出た札は、盤を横切らせず、すぐ置く
            const jumped = ring && tile.style.getPropertyValue('--x') !== ''
                && Math.max(Math.abs(cell % n - Number(tile.style.getPropertyValue('--x'))), Math.abs(Math.floor(cell / n) - Number(tile.style.getPropertyValue('--y')))) > n / 2;
            tile.style.transition = jumped ? 'none' : '';
            tile.style.setProperty('--x', cell % n);
            tile.style.setProperty('--y', Math.floor(cell / n));
            const isHome = value === cell + 1;
            if (isHome) home++;
            tile.classList.toggle('home', isHome);
            tile.classList.toggle('recommended', highlight.has(cell));
            tile.setAttribute('aria-label', `${value}${isHome ? '（合っています）' : ''}`);
        });
        root.classList.toggle('solved', Boolean(decoration.solved));
        count.classList.toggle('solved', Boolean(decoration.solved));
        const moves = Number(state?.moves?.length) || 0;
        if (decoration.solved) {
            count.textContent = `クリア！ ${moves} 手`;
        } else if (ring) {
            count.innerHTML = `<b>${moves}</b> 手　合っている ${home} / ${n * n} 枚`;
        } else {
            count.innerHTML = art === null ? `<b>${moves}</b> 手　合っている ${home} / ${n * n - 1} 枚` : `<b>${moves}</b> 手　そろい ${home}/${n * n - 1}`;
        }
    };

    const nope = (cell) => {
        const tile = nodes.get(tiles[cell]);
        if (!tile) return;
        tile.classList.remove('nope');
        void tile.offsetWidth;
        tile.classList.add('nope');
    };

    const cellOf = (event) => cellAt(grid.getBoundingClientRect(), n, n, event.clientX, event.clientY);

    // 押したタイルを動かす。動かせなければ（空きマスと同じ行・列にない）、タイルを小さく揺らす
    const press = (cell) => {
        if (cell < 0 || !tiles[cell]) return;
        if (chainMoves(n, tiles, cell).length) onInput({ cell });
        else nope(cell);
    };

    // スワイプ：押したタイルから、空きマスのある向きへ動かしたときだけ動かす
    const swipe = (cell, dx, dy) => {
        if (cell < 0 || !tiles[cell]) return;
        const horizontal = Math.abs(dx) >= Math.abs(dy);
        const blank = tiles.indexOf(0);
        const toward = horizontal
            ? Math.floor(blank / n) === Math.floor(cell / n) && Math.sign((blank % n) - (cell % n)) === Math.sign(dx)
            : blank % n === cell % n && Math.sign(Math.floor(blank / n) - Math.floor(cell / n)) === Math.sign(dy);
        if (toward) onInput({ cell });
        else nope(cell);
    };

    // 輪ずらし：なぞった向きの行か列を、なぞった長さのマス数だけずらす
    const slide = (cell, dx, dy) => {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        if (distance < TAP_DISTANCE) { nope(cell); return; }
        const column = Math.abs(dy) > Math.abs(dx);
        const size = grid.getBoundingClientRect().width / n;
        const times = Math.max(1, Math.min(n - 1, Math.round(distance / size) || 1));
        const line = column ? cell % n : Math.floor(cell / n);
        onInput({ shift: codeOf(n, column ? 1 : 0, line, (column ? dy : dx) > 0 ? 1 : -1), times });
    };

    if (!readOnly) {
        field.addEventListener('pointerdown', (event) => {
            if (decoration.solved || event.button > 0 || down) return; // 2本目の指は数えない
            event.preventDefault();
            down = { id: event.pointerId, cell: cellOf(event), x: event.clientX, y: event.clientY };
            try { field.setPointerCapture(event.pointerId); } catch { /* 取れなくても、押した位置は分かる */ }
        });
        field.addEventListener('pointerup', (event) => {
            if (down?.id !== event.pointerId) return;
            const start = down;
            down = null;
            if (decoration.solved || !start || start.cell < 0) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (ring) slide(start.cell, dx, dy);
            else if (Math.hypot(dx, dy) < TAP_DISTANCE) press(start.cell);
            else swipe(start.cell, dx, dy);
        });
        for (const type of ['pointercancel', 'lostpointercapture']) {
            field.addEventListener(type, (event) => { if (down?.id === event.pointerId) down = null; });
        }
    }

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
