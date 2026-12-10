/**
 * スライドパズルの画面
 * タイルを押す（または、空きマスのほうへスワイプする。矢印キーは、タイルが動く向き）と、タイルが空きマスへすべる
 * 空きマスと同じ行か列のタイルを押すと、間のタイルもいっしょにすべる
 * 位置が合っているタイルには、角に緑の印が付く。盤の下に、手数と、合っているタイルの数を出す
 * 動きは CSS の transition。OS の「視差効果を減らす」では、動かさずに入れ替える
 */

import { injectStyle, el, observeSize, cellAt } from '../common/dom.js';
import { tilesAfter, chainMoves, cellForDirection } from './logic.js';

const BEST_KEY = 'sliding-puzzle.bestMoves';
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const TAP_DISTANCE = 10;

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
@media (prefers-reduced-motion: reduce) {
    .sliding-puzzle .tile { transition: none; }
    .sliding-puzzle .face { transition: none; }
    .sliding-puzzle .tile.recommended .face { animation: none; }
    .sliding-puzzle .tile.nope .face { animation: none; }
    .sliding-puzzle.solved .tile .face { animation: none; }
}
`;

// 手数の自己ベスト（盤の大きさごと。端末に保存。保存できなくても遊べる）
function loadBest() {
    try {
        const value = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}');
        return value && typeof value === 'object' ? value : {};
    } catch {
        return {};
    }
}
// 自己ベストを更新したか（初めてのときは false）
function saveBest(size, moves) {
    try {
        const best = loadBest();
        const before = Number.isInteger(best[size]) ? best[size] : null;
        if (before !== null && before <= moves) return { before, updated: false };
        best[size] = moves;
        localStorage.setItem(BEST_KEY, JSON.stringify(best));
        return { before, updated: before !== null };
    } catch {
        return { before: null, updated: false };
    }
}

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('sliding-puzzle', CSS);
    const n = puzzle.size;
    let state = initial;
    let decoration = {};
    let tiles = tilesAfter(puzzle, state?.moves) ?? puzzle.tiles;
    let down = null;
    let recorded = null; // 自己ベストを記録した手数（同じ解けた盤で2回記録しない）
    let bestNote = '';

    const root = el('div', { class: 'sliding-puzzle' });
    const field = el('div', { class: 'field', role: 'group', 'aria-label': '盤面' });
    const grid = el('div', { class: 'grid' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    field.append(grid);
    root.append(field);
    if (!readOnly) root.append(count);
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
    for (let value = 1; value < n * n; value++) {
        const goal = value - 1;
        const hue = Math.round(((Math.floor(goal / n) + (goal % n)) / (2 * n - 2)) * 290 + 20);
        const tile = el('div', { class: 'tile', 'data-tile': value }, [el('div', { class: 'face', text: String(value) })]);
        tile.style.setProperty('--hue', hue);
        tile.style.setProperty('--order', goal);
        nodes.set(value, tile);
        grid.append(tile);
    }

    const stopObserving = observeSize(container, ({ width, height }) => {
        // 盤の下の表示（24px）とすきま（10px）を引いた残りに収める。画面の端にぴったりつかないよう、左右に少しあける（遊び方の図は、入れ物いっぱいに描く）
        const room = readOnly ? height : height - 34;
        const side = Math.floor(Math.min(readOnly ? width : width - 16, room, 86 * n));
        const cs = side / (n + 0.16);
        root.style.setProperty('--cs', `${cs.toFixed(2)}px`);
        field.style.setProperty('--cs', `${cs.toFixed(2)}px`);
    });

    const paint = () => {
        tiles = tilesAfter(puzzle, state?.moves) ?? puzzle.tiles;
        const highlight = new Set(decoration.highlight ?? []);
        let home = 0;
        tiles.forEach((value, cell) => {
            if (!value) return;
            const tile = nodes.get(value);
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
        const moves = state?.moves?.length ?? 0;
        if (decoration.solved) {
            if (recorded !== moves && !readOnly) {
                recorded = moves;
                const { before, updated } = saveBest(n, moves);
                bestNote = before === null ? '（はじめての記録）' : updated ? `（自己ベスト更新。これまで ${before} 手）` : `（自己ベスト ${before} 手）`;
            }
            count.textContent = `クリア！ ${moves} 手${bestNote}`;
        } else {
            recorded = null;
            count.innerHTML = `<b>${moves}</b> 手　合っている ${home} / ${n * n - 1} 枚`;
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

    let onKey = null;
    if (!readOnly) {
        field.addEventListener('pointerdown', (event) => {
            if (decoration.solved || event.button > 0) return;
            event.preventDefault();
            down = { cell: cellOf(event), x: event.clientX, y: event.clientY };
            try { field.setPointerCapture(event.pointerId); } catch { /* 取れなくても、押した位置は分かる */ }
        });
        field.addEventListener('pointerup', (event) => {
            const start = down;
            down = null;
            if (decoration.solved || !start || start.cell < 0) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (Math.hypot(dx, dy) < TAP_DISTANCE) press(start.cell);
            else swipe(start.cell, dx, dy);
        });
        field.addEventListener('pointercancel', () => { down = null; });
        // 矢印キー：タイルが動く向き（上キーなら、空きマスの下のタイルが上へ動く）
        onKey = (event) => {
            const dir = KEYS[event.key];
            if (!dir || event.altKey || event.ctrlKey || event.metaKey || decoration.solved) return;
            if (document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? '')) return;
            if (!root.isConnected || root.offsetParent === null) return;
            event.preventDefault();
            const cell = cellForDirection(n, tiles, dir);
            if (cell >= 0) onInput({ dir });
        };
        document.addEventListener('keydown', onKey);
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
            if (onKey) document.removeEventListener('keydown', onKey);
            root.remove();
        }
    };
}
