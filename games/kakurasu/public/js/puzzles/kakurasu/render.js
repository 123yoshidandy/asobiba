/**
 * カクラスの画面
 * 盤の上と左に位置（1、2、…）、右に各行の数字、下に各列の数字を描く
 * マスを押すたびに、塗る（塗りつぶし）→印（塗らない、の目印。×）→空き の順に切り替わる（指を離したときに入る。別のマスで離せば取りやめ）
 * 色だけで区別しない：塗るは塗りつぶし、印は ×、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * いまの塗りで合計が合った行・列の数字は、下に線が出る。超えた（届かなくなった）数字は、赤で「！」を付ける
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { lineStatus, errorReason } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.kaku { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.kaku svg { display: block; touch-action: none; cursor: pointer; }
.kaku .ghost { pointer-events: none; }
.kaku .ghost-base { fill: var(--cell-bg); opacity: .75; }
.kaku .ghost-mark { opacity: .5; }
.kaku .cell { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 1.6; }
.kaku .cell.filled { fill: var(--accent-strong); }
.kaku .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.kaku .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.kaku .cell.filled.recommended { fill: var(--accent-strong); }
.kaku .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.kaku rect { transform-box: fill-box; transform-origin: center; }
.kaku text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.kaku .weight { fill: var(--ink-faint); font-weight: 600; }
.kaku .target { fill: var(--ink); font-weight: 800; }
.kaku .target.over { fill: var(--error); }
.kaku .cross { stroke: var(--ink-soft); stroke-width: 2.2; stroke-linecap: round; pointer-events: none; }
.kaku .bang { fill: var(--error); font-weight: 800; }
.kaku .okline { stroke: var(--accent-strong); stroke-width: 2.6; stroke-linecap: round; pointer-events: none; }
.kaku.solved .okline { display: none; }
.kaku-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すたびに、塗る → 印（塗らない）→ 空き の順に変わります';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('kakurasu', CSS);
    const { size, rows, cols } = puzzle;
    const n = size * size;
    const span = size + 2;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevMarks = null;
    let wasSolved = false;

    const root = el('div', { class: 'kaku' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${span + 0.1} ${span + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'kaku-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const fs = size >= 8 ? 0.4 : 0.5;
    const labelAt = (cls, x, y, text, fontSize) => {
        const t = svg('text', { class: cls, x: x + 0.5, y: y + 0.53, 'font-size': fontSize });
        t.textContent = String(text);
        board.append(t);
        return t;
    };
    // 位置の目盛り（上と左）
    for (let k = 0; k < size; k++) {
        labelAt('weight', k + 1, 0, k + 1, 0.36);
        labelAt('weight', 0, k + 1, k + 1, 0.36);
    }

    const rects = [];
    const crosses = [];
    const bangs = [];
    for (let i = 0; i < n; i++) {
        const x = (i % size) + 1;
        const y = Math.floor(i / size) + 1;
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const cross = svg('path', { class: 'cross', d: `M${x + 0.32} ${y + 0.32} L${x + 0.68} ${y + 0.68} M${x + 0.68} ${y + 0.32} L${x + 0.32} ${y + 0.68}`, 'vector-effect': 'non-scaling-stroke' });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.24 });
        bang.textContent = '！';
        board.append(rect, cross, bang);
        rects.push(rect); crosses.push(cross); bangs.push(bang);
    }
    // 数字（行は右、列は下）と、合っているときの線
    const targets = [];
    const okLines = [];
    for (let line = 0; line < 2 * size; line++) {
        const isRow = line < size;
        const k = isRow ? line : line - size;
        const value = isRow ? rows[k] : cols[k];
        const x = isRow ? size + 1 : k + 1;
        const y = isRow ? k + 1 : size + 1;
        const text = labelAt('target', x, y, value, value >= 10 ? fs * 0.9 : fs);
        const ok = svg('line', { class: 'okline', x1: x + 0.3, x2: x + 0.7, y1: y + 0.84, y2: y + 0.84, 'vector-effect': 'non-scaling-stroke' });
        board.append(ok);
        targets.push(text); okLines.push(ok);
    }

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : NOTE_HEIGHT + 8;
        const px = Math.max(14, Math.min((width - 4) / (span + 0.1), (height - extra - 4) / (span + 0.1), 56));
        board.setAttribute('width', Math.floor(px * (span + 0.1)));
        board.setAttribute('height', Math.floor(px * (span + 0.1)));
        note.style.width = `${Math.min(width - 4, Math.max(px * span, 300))}px`;
    });

    const paint = () => {
        const marks = state.marks;
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const status = lineStatus(puzzle, marks);
        for (let i = 0; i < n; i++) {
            rects[i].classList.toggle('filled', marks[i] === 1);
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            crosses[i].style.display = marks[i] === 2 ? '' : 'none';
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            const r = Math.floor(i / size) + 1;
            const c = (i % size) + 1;
            rects[i].setAttribute('aria-label', `${r}行${c}列 ${['空き', '塗る', '印（塗らない）'][marks[i]]}`);
        }
        status.forEach((s, line) => {
            targets[line].classList.toggle('over', s.over || s.short);
            okLines[line].style.display = s.ok ? '' : 'none';
        });
        const solvedNow = Boolean(decoration.solved);
        if (prevMarks) for (let i = 0; i < n; i++) if (prevMarks[i] !== marks[i] && marks[i] === 1) Motion.popIn(rects[i], { duration: 200 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevMarks = marks.slice();
        root.classList.toggle('solved', solvedNow);
    };

    const next = (cell) => (state.marks[cell] + 1) % 3;
    const locked = (cell) => readOnly || decoration.solved || cell < 0 || cell >= n;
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
        return value === 2 ? [svg('path', { d: `M${x + 0.3} ${y + 0.3}l0.4 0.4M${x + 0.7} ${y + 0.3}l-0.4 0.4`, style: 'fill: none; stroke: var(--ink-soft); stroke-width: 0.08; stroke-linecap: round' })] : [];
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
                note.textContent = `！のマスは、いまの時点でまちがいです（${errorReason(puzzle, state)}）。赤い数字も同じです`;
            } else note.textContent = LEGEND;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
