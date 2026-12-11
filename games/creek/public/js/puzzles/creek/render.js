/**
 * クリークの画面
 * 盤のマスを押すたびに、黒（塗りつぶし）→印（白で確定の目印。小さな円）→空き の順に切り替わる
 * 数字は、マスの角（頂点）に丸で描く。丸はクリックを通すので、押したところのマスが切り替わる
 * キーボードは、矢印で動き、スペース・Enter で切り替え、B で黒・W で印・0 で空き
 * 色だけで区別しない：黒は塗りつぶし、印は円、まちがいは赤い破線の枠、数字が合った角は丸が太く色つき、ヒントは太い枠
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { blackOf, blackCounts } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.creek { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.creek svg { display: block; touch-action: none; cursor: pointer; }
.creek .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1.4; }
.creek .cell.black { fill: var(--ink); }
.creek .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.creek .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.creek .cell.black.recommended { fill: var(--ink); }
.creek .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.creek rect { transform-box: fill-box; transform-origin: center; }
.creek .node { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 1.6; pointer-events: none; }
.creek .node.met { fill: #dce8f6; fill: color-mix(in srgb, var(--accent) 16%, var(--cell-bg)); stroke: var(--accent-strong); stroke-width: 2.8; }
.creek .node.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--cell-bg); }
.creek .node.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 4 2.5; }
.creek text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.creek .digit { fill: var(--ink); font-weight: 700; }
.creek .ring { fill: none; stroke: var(--accent-strong); stroke-width: 2.4; pointer-events: none; }
.creek.solved .node.met { fill: var(--cell-bg); }
.creek-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すたびに、黒 → 印（白で確定）→ 空き の順に変わります。角の数字は、まわりの黒の数です';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('creek', CSS);
    const { size, clues } = puzzle;
    const m = size - 1;
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevMarks = null;
    let wasSolved = false;

    const root = el('div', { class: 'creek' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${size + 0.1} ${size + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'creek-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const rings = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const ring = svg('circle', { class: 'ring', cx: x + 0.5, cy: y + 0.5, r: 0.15, 'vector-effect': 'non-scaling-stroke' });
        board.append(rect, ring);
        rects.push(rect); rings.push(ring);
    }
    // 角の数字は、マスの上に重ねる
    const nodes = new Map();
    clues.forEach((c, v) => {
        if (c < 0) return;
        const cx = (v % m) + 1;
        const cy = Math.floor(v / m) + 1;
        const node = svg('circle', { class: 'node', cx, cy, r: size >= 9 ? 0.24 : 0.27, 'vector-effect': 'non-scaling-stroke' });
        const text = svg('text', { class: 'digit', x: cx, y: cy + 0.02, 'font-size': size >= 9 ? 0.34 : 0.38 });
        text.textContent = String(c);
        board.append(node, text);
        nodes.set(v, node);
    });

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : NOTE_HEIGHT + 8;
        const px = Math.max(16, Math.min((width - 4) / (size + 0.1), (height - extra - 4) / (size + 0.1), 62));
        board.setAttribute('width', Math.floor(px * (size + 0.1)));
        board.setAttribute('height', Math.floor(px * (size + 0.1)));
        note.style.width = `${Math.min(width - 4, Math.max(px * size, 300))}px`;
    });

    const paint = () => {
        const marks = state.marks;
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const counts = blackCounts(puzzle, blackOf(state));
        for (let i = 0; i < n; i++) {
            const black = marks[i] === 1;
            rects[i].classList.toggle('black', black);
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            rings[i].style.display = marks[i] === 2 ? '' : 'none';
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${['空き', '黒', '印（白）'][marks[i]]}`);
        }
        for (const [v, node] of nodes) {
            node.classList.toggle('met', counts[v] === clues[v]);
            node.classList.toggle('recommended', lit.has(n + v));
            node.classList.toggle('error', errors.has(n + v));
        }
        const solvedNow = Boolean(decoration.solved);
        if (prevMarks) for (let i = 0; i < n; i++) if (prevMarks[i] !== marks[i] && marks[i] === 1) Motion.popIn(rects[i], { duration: 200 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevMarks = marks.slice();
        root.classList.toggle('solved', solvedNow);
    };

    const next = (cell) => (state.marks[cell] + 1) % 3;
    const set = (cell, value) => {
        if (readOnly || decoration.solved || cell < 0 || cell >= n) return;
        onInput({ type: 'mark', cell, value });
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0) return;
        const target = event.target;
        if (target.dataset?.cell === undefined) return;
        event.preventDefault();
        selected = Number(target.dataset.cell);
        set(selected, next(selected));
        paint();
    });

    const onKey = (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(event.target?.tagName ?? '')) return;
        if (!root.isConnected || decoration.solved) return;
        const moves = { ArrowUp: -size, ArrowDown: size, ArrowLeft: -1, ArrowRight: 1 };
        if (moves[event.key]) {
            if (selected < 0) selected = 0;
            else {
                const to = selected + moves[event.key];
                const sameRow = Math.abs(moves[event.key]) === 1 ? Math.floor(to / size) === Math.floor(selected / size) : true;
                if (to >= 0 && to < n && sameRow) selected = to;
            }
            paint();
        } else if (selected >= 0 && (event.key === ' ' || event.key === 'Enter')) set(selected, next(selected));
        else if (selected >= 0 && (event.key === 'b' || event.key === 'B')) set(selected, 1);
        else if (selected >= 0 && (event.key === 'w' || event.key === 'W')) set(selected, 2);
        else if (selected >= 0 && ['0', 'Backspace', 'Delete'].includes(event.key)) set(selected, 0);
        else return;
        event.preventDefault();
    };
    if (!readOnly) document.addEventListener('keydown', onKey);

    paint();
    return {
        update(nextState, options = {}) {
            state = nextState;
            decoration = options;
            const first = options.highlight?.find(i => i < n);
            if (first !== undefined) selected = first;
            if (options.errors?.length) {
                note.textContent = '赤い破線は、いまの時点でまちがいです（黒が多すぎる・数字に届かない・白の印がつながれない・白が分かれている）';
            } else note.textContent = LEGEND;
            paint();
        },
        destroy() {
            stopObserving();
            document.removeEventListener('keydown', onKey);
            root.remove();
        }
    };
}
