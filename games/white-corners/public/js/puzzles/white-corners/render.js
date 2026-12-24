/**
 * 三角と白い四角の画面。マスの四すみの近くを押すとその角が黒い三角、まん中は白の印、同じ所をもう一度で消す
 * 色だけで区別しない：三角は形、白の印は点、まちがいは破線の枠と「！」
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { violations, WHITE, DOT, CORNERS } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.corners { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.corners svg { display: block; touch-action: manipulation; cursor: pointer; }
.corners .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1.2; }
.corners .cell.black { fill: var(--ink); stroke: var(--ink); }
.corners .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.6; }
.corners .tri { fill: var(--accent-strong); pointer-events: none; }
.corners .dot { fill: var(--ink-soft); pointer-events: none; }
.corners text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.corners .num { fill: #fff; font-weight: 800; }
.corners .err { fill: none; stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; pointer-events: none; }
.corners .bang { fill: var(--error); font-weight: 800; stroke: #fff; stroke-width: .06; paint-order: stroke; }
.corners-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.corners-note.bad { color: var(--error); font-weight: 600; }
`;

const LEGEND = '角の近くで三角、まん中で白の印';
// 黒い角ごとの、三角の3つの頂点
const POINTS = ['', [[0, 0], [1, 0], [0, 1]], [[0, 0], [1, 0], [1, 1]], [[1, 0], [1, 1], [0, 1]], [[0, 0], [1, 1], [0, 1]]];

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('white-corners', CSS);
    const { width, height, cells } = puzzle;
    let state = initial;
    let decoration = {};
    let prev = null;
    let wasSolved = false;

    const root = el('div', { class: 'corners' });
    const board = svg('svg', { viewBox: `-0.06 -0.06 ${width + 0.12} ${height + 0.12}`, role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'corners-note', 'aria-live': 'polite' }, [LEGEND]);
    root.append(board);
    if (!readOnly) root.append(note);
    const rects = cells.map((n, i) => svg('rect', { class: `cell${n === WHITE ? '' : ' black'}`, x: i % width, y: Math.floor(i / width), width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i }));
    const layer = svg('g', { 'pointer-events': 'none' });
    board.append(...rects, layer);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width: w, height: h }) => {
        const extra = readOnly ? 0 : 44;
        const px = Math.max(10, Math.min((w - 4) / (width + 0.12), (h - extra - 4) / (height + 0.12), 62));
        board.setAttribute('width', Math.floor(px * (width + 0.12)));
        board.setAttribute('height', Math.floor(px * (height + 0.12)));
        note.style.width = `${Math.min(w - 4, 340)}px`;
    });

    const text = (cls, x, y, fontSize, content) => {
        const node = svg('text', { class: cls, x, y, 'font-size': fontSize });
        node.textContent = content;
        return node;
    };

    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const nodes = [];
        const marks = [];
        const fresh = [];
        cells.forEach((n, i) => {
            const x = i % width;
            const y = Math.floor(i / width);
            const v = state.values[i];
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].setAttribute('aria-label', `${y + 1}行${x + 1}列 ${n !== WHITE ? (n >= 0 ? `黒いマス 数字 ${n}` : '黒いマス') : v === DOT ? '白の印' : v ? `${CORNERS[v]}が黒い三角` : '空き'}`);
            if (n >= 0) nodes.push(text('num', x + 0.5, y + 0.52, 0.56, String(n)));
            if (v >= 1 && v <= 4) {
                const node = svg('polygon', { class: 'tri', points: POINTS[v].map(([px, py]) => `${x + px * 0.94 + 0.03},${y + py * 0.94 + 0.03}`).join(' ') });
                nodes.push(node);
                if (prev && prev[i] !== v) fresh.push(node);
            } else if (v === DOT) {
                nodes.push(svg('circle', { class: 'dot', cx: x + 0.5, cy: y + 0.5, r: 0.09 }));
            }
            if (errors.has(i)) {
                marks.push(svg('rect', { class: 'err', x: x + 0.07, y: y + 0.07, width: 0.86, height: 0.86, 'vector-effect': 'non-scaling-stroke' }));
                marks.push(text('bang', x + 0.82, y + 0.2, 0.34, '！'));
            }
        });
        layer.replaceChildren(...nodes, ...marks);
        fresh.forEach(node => Motion.popIn(node, { duration: 160 }));
        prev = state.values.slice();
        const why = errors.size ? violations(puzzle, state.values).reason : '';
        note.textContent = why ? `まちがい：${why}` : LEGEND;
        note.classList.toggle('bad', Boolean(why));
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
    };

    board.addEventListener('click', (event) => {
        if (readOnly || decoration.solved) return;
        const box = board.getBoundingClientRect();
        const unit = box.width / (width + 0.12);
        const inner = { left: box.left + 0.06 * unit, top: box.top + 0.06 * unit, width: unit * width, height: unit * height };
        const cell = cellAt(inner, width, height, event.clientX, event.clientY);
        if (cell < 0 || cells[cell] !== WHITE) return;
        // マスの中心からの向き。中心の円の中は白の印
        const dx = (event.clientX - inner.left) / unit - (cell % width) - 0.5;
        const dy = (event.clientY - inner.top) / unit - Math.floor(cell / width) - 0.5;
        const value = Math.hypot(dx, dy) < 0.2 ? DOT : dy < 0 ? (dx < 0 ? 1 : 2) : (dx < 0 ? 4 : 3);
        onInput({ type: 'set', cell, value: state.values[cell] === value ? 0 : value });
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
