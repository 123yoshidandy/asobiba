/**
 * ドミノサの画面：上に数字の盤、下に組の表
 * 色だけで区別しない：牌は太い枠、× は×印、まちがいは破線と「！」、置いた組は表の枠と✓
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { layout, pairOf, pairId } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.dl01 { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; overflow: hidden; }
.dl01 > svg { display: block; flex: none; touch-action: none; user-select: none; }
.dl01-cell { fill: var(--cell-bg); stroke: var(--line); stroke-width: 1; }
.dl01-num { fill: var(--ink); font-weight: 800; }
.dl01-tile { fill: var(--accent-soft); stroke: var(--accent-strong); stroke-width: 5; }
.dl01-tile.bad { stroke: var(--error); stroke-dasharray: 10 6; }
.dl01-x { stroke: var(--ink-soft); stroke-width: 4; stroke-linecap: round; fill: none; }
.dl01-hint { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 6; }
.dl01-spot { fill: none; stroke: var(--hint); stroke-width: 4; stroke-dasharray: 8 6; }
.dl01-bang { fill: var(--error); font-weight: 800; }
.dl01-pairs { flex: none; display: grid; gap: 2px; }
.dl01-pairs button { width: var(--chip); height: var(--row); margin: 0; padding: 0; border: 1px solid var(--ink-faint); border-radius: 5px; background: var(--cell-bg); color: var(--ink); font: 700 10px/1 inherit; white-space: nowrap; min-width: 0; min-height: 0; box-shadow: none; touch-action: manipulation; }
.dl01-pairs button.used { border: 2px solid var(--accent-strong); background: var(--accent-soft); color: var(--ink-soft); text-decoration: line-through; }
.dl01-pairs button.bad { border: 2px dashed var(--error); color: var(--error); }
.dl01-pairs button[aria-pressed="true"] { border: 3px solid var(--hint); }
/* 縦長の画面：三角の空きを詰めて四角に並べ、行を高くする */
.dl01.flat { gap: 4px; }
.dl01.flat .dl01-pairs span { display: none; }
/* 低い横画面：盤の右に組の表を置く。組が多くて入りきらなければ、表だけを縦に送る */
.dl01.side { flex-direction: row; gap: 12px; }
.dl01.side .dl01-pairs { max-height: 100%; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; }
`;

const S = 100;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('domino-lines', CSS);
    const geo = layout(puzzle.n);
    const { w, h, edges } = geo;
    let state = initial;
    let decoration = {};
    let spot = -1;
    let wasSolved = false;
    const root = el('div', { class: 'dl01' });
    const board = svg('svg', { viewBox: `-4 -4 ${w * S + 8} ${h * S + 8}`, role: 'group', 'aria-label': `${w}列${h}行の数字の盤` });
    root.append(board);
    container.replaceChildren(root);

    const at = (i) => [(i % w) * S, Math.floor(i / w) * S];
    const middle = (e) => {
        const [a, b] = edges[e].map(at);
        return [(a[0] + b[0]) / 2 + S / 2, (a[1] + b[1]) / 2 + S / 2];
    };
    const rectOf = (e, pad) => {
        const [a, b] = edges[e].map(at);
        return { x: a[0] + pad, y: a[1] + pad, width: b[0] - a[0] + S - pad * 2, height: b[1] - a[1] + S - pad * 2, rx: 22 };
    };

    let pairButtons = [];
    if (!readOnly) {
        const list = el('div', { class: 'dl01-pairs', role: 'group', 'aria-label': '数字の組' });
        list.style.gridTemplateColumns = `repeat(${puzzle.n + 1}, var(--chip))`;
        for (let b = 0; b <= puzzle.n; b++) {
            for (let a = 0; a <= puzzle.n; a++) {
                if (a > b) {
                    list.append(el('span'));
                    continue;
                }
                const id = pairId(a, b);
                const button = el('button', { type: 'button', 'aria-pressed': 'false' }, [`${a}-${b}`]);
                button.addEventListener('click', () => {
                    spot = spot === id ? -1 : id;
                    paint();
                });
                pairButtons[id] = button;
                list.append(button);
            }
        }
        root.append(list);
    }

    // 指の位置（盤の座標）
    const point = (event) => {
        const box = board.getBoundingClientRect();
        const k = (w * S + 8) / box.width;
        return [(event.clientX - box.left) * k - 4, (event.clientY - box.top) * k - 4];
    };
    const cellAt = ([x, y]) => (x < 0 || y < 0 || x >= w * S || y >= h * S ? -1 : Math.floor(y / S) * w + Math.floor(x / S));
    // 押した所に、いちばん近い境目
    const nearestEdge = ([x, y]) => {
        let best = -1;
        let distance = S * 0.75;
        edges.forEach((_, e) => {
            const [mx, my] = middle(e);
            const d = Math.abs(x - mx) + Math.abs(y - my);
            if (d < distance) {
                best = e;
                distance = d;
            }
        });
        return best;
    };

    let start = null;
    let finger = null; // 押している指
    if (!readOnly) {
        board.addEventListener('pointerdown', (event) => {
            if (start && event.isPrimary === false) return; // 2本目の指は数えない
            finger = event.pointerId;
            start = point(event);
            board.setPointerCapture?.(event.pointerId);
        });
        board.addEventListener('pointerup', (event) => {
            if (event.pointerId !== finger || !start || decoration.solved) return;
            const from = start;
            start = null;
            const end = point(event);
            const a = cellAt(from);
            const b = cellAt(end);
            // 隣のマスまでなぞった
            if (a >= 0 && b >= 0 && a !== b && Math.hypot(end[0] - from[0], end[1] - from[1]) > S * 0.45) {
                const e = edges.findIndex(([i, j]) => (i === a && j === b) || (i === b && j === a));
                if (e >= 0) onInput({ type: 'set', index: e, value: state.edges[e] === 1 ? 0 : 1 });
                return;
            }
            const e = nearestEdge(from);
            if (e >= 0) onInput({ type: 'set', index: e, value: (state.edges[e] + 1) % 3 });
        });
        board.addEventListener('pointercancel', (event) => { if (event.pointerId === finger) start = null; });
    }

    function paint() {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const parts = [];
        puzzle.cells.forEach((_, i) => {
            const [x, y] = at(i);
            parts.push(svg('rect', { class: 'dl01-cell', x, y, width: S, height: S }));
        });
        state.edges.forEach((v, e) => {
            if (v === 1) parts.push(svg('rect', { class: `dl01-tile${errors.has(e) ? ' bad' : ''}`, ...rectOf(e, 9) }));
        });
        if (spot >= 0) edges.forEach((_, e) => { if (pairOf(puzzle, e) === spot) parts.push(svg('rect', { class: 'dl01-spot', ...rectOf(e, 18) })); });
        for (const e of lit) if (edges[e]) parts.push(svg('rect', { class: 'dl01-hint recommended', ...rectOf(e, 4) }));
        puzzle.cells.forEach((value, i) => {
            const [x, y] = at(i);
            const text = svg('text', { class: 'dl01-num', x: x + S / 2, y: y + S / 2, 'font-size': 52, 'text-anchor': 'middle' });
            text.textContent = value;
            parts.push(text);
        });
        state.edges.forEach((v, e) => {
            const [x, y] = middle(e);
            if (v === 2) parts.push(svg('path', { class: 'dl01-x', d: `M${x - 10} ${y - 10}l20 20m0-20l-20 20` }));
            if (errors.has(e)) {
                const bang = svg('text', { class: 'dl01-bang', x, y, 'font-size': 40, 'text-anchor': 'middle' });
                bang.textContent = '！';
                parts.push(bang);
            }
        });
        board.replaceChildren(...parts);
        const count = new Map();
        state.edges.forEach((v, e) => { if (v === 1) count.set(pairOf(puzzle, e), (count.get(pairOf(puzzle, e)) ?? 0) + 1); });
        pairButtons.forEach((button, id) => {
            if (!button) return;
            button.className = count.get(id) > 1 ? 'bad' : count.get(id) ? 'used' : '';
            button.setAttribute('aria-pressed', String(spot === id));
        });
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.03 });
        wasSolved = solvedNow;
    }

    const stopObserving = observeSize(container, ({ width, height }) => {
        const rows = puzzle.n + 1;
        // 低い横画面では、下に置くと組のボタンが押せない低さになるので、横に並べる（行は 32〜44px）
        const side = !readOnly && height < 320 && width > height * 1.5;
        // 縦長の画面では、10組は5列、21・28組は7列に詰める
        const flat = !readOnly && !side && height >= width;
        const cols = flat ? (puzzle.n <= 3 ? 5 : 7) : rows;
        const lines = flat ? Math.ceil(geo.pairs / cols) : rows;
        let row = 0;
        let tray = 0;
        if (side) {
            row = Math.max(32, Math.min(44, Math.floor(height / rows) - 3));
        } else if (!readOnly) {
            row = Math.max(17, Math.min(24, Math.floor(height * 0.24 / rows)));
            tray = rows * (row + 2) + 8;
        }
        if (flat) {
            // 三角の表が使っていた高さと、盤の下に余る高さの大きいほうに収める
            const room = Math.max(tray, height - 4 - Math.min((width - 4) / w, 64) * h);
            row = Math.max(32, Math.min(44, Math.floor((room - 4) / lines) - 2));
            tray = lines * (row + 2) + 4;
        }
        const chip = flat
            ? Math.min(44, Math.floor((width - 16 - (cols - 1) * 2) / cols))
            : Math.min(side ? 44 : 40, Math.floor((side ? width / 2 : width - 16) / rows));
        const taken = side ? rows * (chip + 2) + 12 : 0;
        const cell = Math.min((width - taken - 4) / w, (height - tray - 4) / h, 64);
        root.classList.toggle('side', side);
        root.classList.toggle('flat', flat);
        if (pairButtons.length > 0) root.querySelector('.dl01-pairs').style.gridTemplateColumns = `repeat(${cols}, var(--chip))`;
        board.setAttribute('width', String(Math.floor(cell * w)));
        board.setAttribute('height', String(Math.floor(cell * w * (h * S + 8) / (w * S + 8))));
        root.style.setProperty('--row', `${row}px`);
        root.style.setProperty('--chip', `${chip}px`);
    });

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
