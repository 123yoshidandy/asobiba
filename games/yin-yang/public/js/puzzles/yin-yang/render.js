/**
 * インヤンの画面
 * マスを押すたびに、白 → 黒 → 空き の順に切り替わる。最初から色が入っているマス（ヒント）は、輪（○・●）の印が付き、押しても動かない（指を離したときに入る。別のマスで離せば取りやめ）
 * 色だけで区別しない：空きは薄い灰色に小さな点、白は明るいマス、黒は塗りつぶし、ヒントは太い輪、まちがいは赤い破線の枠と「！」、おすすめは太い枠
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { WHITE, BLACK, UNK, colorsOf, errorReason } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.yy { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.yy svg { display: block; touch-action: none; cursor: pointer; }
.yy .ghost { pointer-events: none; }
.yy .ghost-base { fill: var(--cell-bg); opacity: .75; }
.yy .ghost-mark { opacity: .5; }
.yy .cell { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 1.6; }
.yy .cell.empty { fill: var(--line); fill-opacity: .55; }
.yy .cell.black { fill: var(--ink); }
.yy .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.yy .cell.recommended { stroke: var(--hint); stroke-width: 3.6; }
.yy .cell.recommended.empty, .yy .cell.recommended.white { fill: var(--hint-fill); }
.yy .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.yy rect { transform-box: fill-box; transform-origin: center; }
.yy .dot { fill: var(--ink-faint); pointer-events: none; }
.yy .ring { fill: none; stroke: var(--ink); stroke-width: 2.8; pointer-events: none; }
.yy .ring.on-black { stroke: var(--cell-bg); }
.yy .bang { fill: var(--error); font-weight: 800; text-anchor: middle; dominant-baseline: central; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.yy .bang.on-black { fill: #ff8a7d; }
.yy-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すたびに、白 → 黒 → 空き の順に変わります（○・● の輪があるマスは動かせません）';
const NAMES = ['空き', '白', '黒'];

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('yin-yang', CSS);
    const { size, grid } = puzzle;
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevColors = null;
    let wasSolved = false;

    const root = el('div', { class: 'yy' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${size + 0.1} ${size + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'yy-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const rings = [];
    const dots = [];
    const bangs = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const ring = svg('circle', { class: 'ring', cx: x + 0.5, cy: y + 0.5, r: 0.27, 'vector-effect': 'non-scaling-stroke' });
        const dot = svg('circle', { class: 'dot', cx: x + 0.5, cy: y + 0.5, r: 0.045 });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.26 });
        bang.textContent = '！';
        board.append(rect, dot, ring, bang);
        rects.push(rect); rings.push(ring); dots.push(dot); bangs.push(bang);
        ring.style.display = grid[i] > 0 ? '' : 'none';
    }

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : NOTE_HEIGHT + 8;
        const px = Math.max(16, Math.min((width - 4) / (size + 0.1), (height - extra - 4) / (size + 0.1), 62));
        board.setAttribute('width', Math.floor(px * (size + 0.1)));
        board.setAttribute('height', Math.floor(px * (size + 0.1)));
        note.style.width = `${Math.min(width - 4, Math.max(px * size, 300))}px`;
    });

    const paint = () => {
        const colors = colorsOf(puzzle, state.marks);
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        for (let i = 0; i < n; i++) {
            const c = colors[i];
            rects[i].classList.toggle('white', c === WHITE);
            rects[i].classList.toggle('black', c === BLACK);
            rects[i].classList.toggle('empty', c === UNK);
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            dots[i].style.display = c === UNK ? '' : 'none';
            rings[i].classList.toggle('on-black', c === BLACK);
            bangs[i].classList.toggle('on-black', c === BLACK);
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            const label = `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${grid[i] > 0 ? `ヒント ${NAMES[c]}` : NAMES[c]}`;
            rects[i].setAttribute('aria-label', label);
        }
        const solvedNow = Boolean(decoration.solved);
        if (prevColors) for (let i = 0; i < n; i++) if (prevColors[i] !== colors[i] && colors[i] !== UNK) Motion.popIn(rects[i], { duration: 200 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevColors = colors;
    };

    const next = (cell) => (state.marks[cell] + 1) % 3;
    const locked = (cell) => readOnly || decoration.solved || cell < 0 || grid[cell] > 0;
    const set = (cell, value) => {
        if (locked(cell)) return;
        onInput({ type: 'mark', cell, value });
    };

    // 離したときに確定する。押している間は、入る形を薄く見せる（別のマスで離す・取り消し・2本目の指では入れない）
    let press = null; // { pointer, cell, target, over }
    const ghost = svg('g', { class: 'ghost' });
    board.append(ghost);
    const ghostShape = (value, x, y) => {
        if (value === 1) return [svg('circle', { cx: x + 0.5, cy: y + 0.5, r: 0.36, style: 'fill: var(--cell-bg); stroke: var(--ink); stroke-width: 0.06' })];
        return value === 2 ? [svg('circle', { cx: x + 0.5, cy: y + 0.5, r: 0.36, style: 'fill: var(--ink); stroke: var(--ink); stroke-width: 0.06' })] : [];
    };
    const showGhost = () => {
        if (!press?.over || locked(press.cell)) return ghost.replaceChildren();
        const [x, y] = [Number(press.target.getAttribute('x')), Number(press.target.getAttribute('y'))];
        const base = svg('rect', { class: 'ghost-base', x: x + 0.08, y: y + 0.08, width: 0.84, height: 0.84 });
        const shape = svg('g', { class: 'ghost-mark' });
        shape.append(...ghostShape(next(press.cell), x, y));
        ghost.replaceChildren(base, shape);
    };
    const inside = (event) => {
        const r = press.target.getBoundingClientRect();
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
    };
    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || press) return;
        const target = event.target;
        if (target.dataset?.cell === undefined) return;
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        press = { pointer: event.pointerId, cell: Number(target.dataset.cell), target, over: true };
        showGhost();
    });
    board.addEventListener('pointermove', (event) => {
        if (!press || event.pointerId !== press.pointer) return;
        const over = inside(event);
        if (over === press.over) return;
        press.over = over;
        showGhost();
    });
    board.addEventListener('pointerup', (event) => {
        if (!press || event.pointerId !== press.pointer) return;
        const { cell } = press;
        const over = inside(event);
        press = null;
        showGhost();
        if (!over) return;
        selected = cell;
        set(cell, next(cell));
        paint();
    });
    board.addEventListener('pointercancel', (event) => {
        if (!press || event.pointerId !== press.pointer) return;
        press = null;
        showGhost();
    });

    paint();
    return {
        update(nextState, options = {}) {
            state = nextState;
            decoration = options;
            if (options.highlight?.length) selected = options.highlight[0];
            if (options.errors?.length) {
                note.textContent = `！のマスは、いまの時点でまちがいです（${errorReason(puzzle, state)}）`;
            } else note.textContent = LEGEND;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
