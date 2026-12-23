/**
 * のりのりの画面
 * マスを押すたびに、黒（塗りつぶし）→印（白で確定の目印。円）→空き の順に切り替わる（指を離したときに入る。別のマスで離せば取りやめ）
 * 領域は太い線で区切り、うすい色の違いも付ける（色だけに頼らない。線が主）
 * 色だけで区別しない：黒は塗りつぶし、印は円、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { geometry, errorReason } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.nor { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.nor svg { display: block; touch-action: none; cursor: pointer; }
.nor .ghost { pointer-events: none; }
.nor .ghost-base { fill: var(--cell-bg); opacity: .75; }
.nor .ghost-mark { opacity: .5; }
.nor .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1; }
.nor .cell.t1 { fill: color-mix(in srgb, var(--accent) 11%, var(--cell-bg)); }
.nor .cell.t2 { fill: color-mix(in srgb, var(--hint) 15%, var(--cell-bg)); }
.nor .cell.t3 { fill: color-mix(in srgb, var(--ink) 7%, var(--cell-bg)); }
.nor .cell.black { fill: var(--ink); }
.nor .cell.recommended { fill: var(--hint-fill); }
.nor .cell.black.recommended { fill: var(--ink); }
.nor .edge { fill: none; stroke: var(--ink); stroke-width: 3; stroke-linecap: square; pointer-events: none; }
.nor .ov { fill: none; stroke: none; pointer-events: none; }
.nor .ov.selected { stroke: var(--accent); stroke-width: 3.4; }
.nor .ov.recommended { stroke: var(--hint); stroke-width: 3.6; }
.nor .ov.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.nor text { text-anchor: middle; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.nor .ring { fill: none; stroke: var(--accent-strong); stroke-width: 2.6; pointer-events: none; }
.nor .bang { fill: var(--error); font-weight: 800; }
.nor-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すたびに、黒 → 印（白で確定）→ 空き の順に変わります';

// 隣りあう領域がちがう色になるように、うすい色（0〜3）を割り当てる
function tints(size, regions) {
    const geo = geometry(size);
    const count = Math.max(...regions) + 1;
    const near = Array.from({ length: count }, () => new Set());
    regions.forEach((r, i) => { for (const c of geo.neighbors[i]) if (regions[c] !== r) near[r].add(regions[c]); });
    const color = new Array(count).fill(-1);
    for (let r = 0; r < count; r++) {
        const used = new Set([...near[r]].map(q => color[q]));
        let t = 0;
        while (used.has(t) && t < 3) t++;
        color[r] = t;
    }
    return regions.map(r => color[r]);
}

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('norinori', CSS);
    const { size, regions } = puzzle;
    const n = size * size;
    const tint = tints(size, regions);
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevMarks = null;
    let wasSolved = false;

    const root = el('div', { class: 'nor' });
    const board = svg('svg', { viewBox: `-0.1 -0.1 ${size + 0.2} ${size + 0.2}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'nor-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const overlays = [];
    const rings = [];
    const bangs = [];
    let edges = '';
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: `cell t${tint[i]}`, x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        rects.push(rect);
        // 領域の境目（右・下のとなりとちがうとき、その辺）。盤の外のふちも太く
        if (x === 0) edges += `M${x} ${y}V${y + 1}`;
        if (y === 0) edges += `M${x} ${y}H${x + 1}`;
        if (x === size - 1 || regions[i + 1] !== regions[i]) edges += `M${x + 1} ${y}V${y + 1}`;
        if (y === size - 1 || regions[i + size] !== regions[i]) edges += `M${x} ${y + 1}H${x + 1}`;
    }
    board.append(svg('path', { class: 'edge', d: edges, 'vector-effect': 'non-scaling-stroke' }));
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const overlay = svg('rect', { class: 'ov', x: x + 0.06, y: y + 0.06, width: 0.88, height: 0.88, 'vector-effect': 'non-scaling-stroke' });
        const ring = svg('circle', { class: 'ring', cx: x + 0.5, cy: y + 0.5, r: 0.2, 'vector-effect': 'non-scaling-stroke' });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.26 });
        bang.textContent = '！';
        board.append(overlay, ring, bang);
        overlays.push(overlay); rings.push(ring); bangs.push(bang);
    }

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : NOTE_HEIGHT + 8;
        const px = Math.max(16, Math.min((width - 4) / (size + 0.2), (height - extra - 4) / (size + 0.2), 62));
        board.setAttribute('width', Math.floor(px * (size + 0.2)));
        board.setAttribute('height', Math.floor(px * (size + 0.2)));
        note.style.width = `${Math.min(width - 4, Math.max(px * size, 300))}px`;
    });

    const paint = () => {
        const marks = state.marks;
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        for (let i = 0; i < n; i++) {
            const black = marks[i] === 1;
            rects[i].classList.toggle('black', black);
            rects[i].classList.toggle('recommended', lit.has(i));
            overlays[i].classList.toggle('selected', i === selected && !lit.has(i) && !errors.has(i));
            overlays[i].classList.toggle('recommended', lit.has(i));
            overlays[i].classList.toggle('error', errors.has(i));
            rings[i].style.display = marks[i] === 2 ? '' : 'none';
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 領域${regions[i] + 1} ${['空き', '黒', '印（白）'][marks[i]]}`);
        }
        const solvedNow = Boolean(decoration.solved);
        if (prevMarks) for (let i = 0; i < n; i++) if (prevMarks[i] !== marks[i] && marks[i] === 1) Motion.popIn(rects[i], { duration: 200 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevMarks = marks.slice();
        root.classList.toggle('solved', solvedNow);
    };

    const next = (cell) => (state.marks[cell] + 1) % 3;
    const locked = (cell) => readOnly || decoration.solved || cell < 0;
    const set = (cell, value) => {
        if (locked(cell)) return;
        onInput({ type: 'mark', cell, value });
    };

    // 離したときに確定する。押している間は、入る形を薄く見せる（別のマスで離す・取り消し・2本目の指では入れない）
    let press = null; // { pointer, cell, target, over }
    const ghost = svg('g', { class: 'ghost' });
    board.append(ghost);
    const ghostShape = (value, x, y) => {
        if (value === 1) return [svg('rect', { x: x + 0.1, y: y + 0.1, width: 0.8, height: 0.8, style: 'fill: var(--ink)' })];
        return value === 2 ? [svg('circle', { cx: x + 0.5, cy: y + 0.5, r: 0.36, style: 'fill: none; stroke: var(--accent-strong); stroke-width: 0.07' })] : [];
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
