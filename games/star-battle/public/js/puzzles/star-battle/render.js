/**
 * スターバトルの画面
 * マスを押すたびに、星 → 点（星がないと決めた印）→ 空き の順に切り替わる。キーボードは、矢印で動き、スペース・Enter で切り替え、S で星・X で点・0 で空き
 * 領域は、うすい色と太い線で分ける（色だけで区別しない）。星は星形、点は小さな丸、まちがいは赤い破線の枠と「！」、ヒントは太い枠と色
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import * as Motion from '../../motion/motion.js';

// 領域の色（最大12領域。となりあう領域も別の色になる）
const PALETTE = ['#f4c7c3', '#f8dfa8', '#e0ebac', '#b9e2bd', '#b4dfe6', '#bbcff3', '#d4c4f1', '#f1c3e2', '#dcd2bf', '#c4d8d0', '#f3d0b0', '#cfe0f5'];

const CSS = `
.sbt { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.sbt svg { display: block; touch-action: none; cursor: pointer; }
.sbt .cell { stroke: var(--ink-faint); stroke-width: 1; }
.sbt .border { stroke: var(--ink); stroke-width: 3; stroke-linecap: square; pointer-events: none; }
.sbt .frame { fill: none; pointer-events: none; stroke: none; }
.sbt .frame.selected { stroke: var(--accent-strong); stroke-width: 3.4; }
.sbt .frame.recommended { stroke: var(--hint); stroke-width: 3.8; fill: var(--hint-fill); }
.sbt .frame.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.sbt .star { fill: var(--ink); stroke: var(--ink); stroke-width: .02; stroke-linejoin: round; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.sbt .dot { fill: var(--ink-soft); pointer-events: none; transform-box: fill-box; transform-origin: center; }
.sbt .bang { fill: var(--error); font-weight: 800; text-anchor: middle; dominant-baseline: central; pointer-events: none; }
.sbt.solved .star { fill: var(--accent-strong); stroke: var(--accent-strong); }
.sbt-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すたびに、星 → 点（星がない）→ 空き の順に変わります';

// 5つのとがりの星の頂点（中心 0,0・半径 r）
const starPoints = (r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 ? r * 0.42 : r;
    return `${(Math.cos(angle) * radius).toFixed(3)},${(Math.sin(angle) * radius).toFixed(3)}`;
}).join(' ');

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('star-battle', CSS);
    const { size, regions } = puzzle;
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevMarks = null;
    let wasSolved = false;

    const root = el('div', { class: 'sbt' });
    const board = svg('svg', { viewBox: `-0.1 -0.1 ${size + 0.2} ${size + 0.2}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'sbt-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const frames = [];
    const glyphs = [];
    const dots = [];
    const bangs = [];
    const cellLayer = svg('g');
    const borderLayer = svg('g');
    const topLayer = svg('g');
    board.append(cellLayer, borderLayer, topLayer);
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, fill: PALETTE[regions[i] % PALETTE.length], 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        cellLayer.append(rect);
        rects.push(rect);
        const frame = svg('rect', { class: 'frame', x: x + 0.03, y: y + 0.03, width: 0.94, height: 0.94, 'vector-effect': 'non-scaling-stroke' });
        const star = svg('polygon', { class: 'star', points: starPoints(0.36) });
        const holder = svg('g', { transform: `translate(${x + 0.5} ${y + 0.53})` });
        holder.append(star);
        const dot = svg('circle', { class: 'dot', cx: x + 0.5, cy: y + 0.5, r: 0.09 });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.26 });
        bang.textContent = '！';
        topLayer.append(frame, holder, dot, bang);
        frames.push(frame); glyphs.push(star); dots.push(dot); bangs.push(bang);
    }
    // 領域の境の太い線（盤の外わくも）
    const line = (x1, y1, x2, y2) => borderLayer.append(svg('line', { class: 'border', x1, y1, x2, y2, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            const g = regions[r * size + c];
            if (c === 0 || regions[r * size + c - 1] !== g) line(c, r, c, r + 1);
            if (r === 0 || regions[(r - 1) * size + c] !== g) line(c, r, c + 1, r);
            if (c === size - 1) line(size, r, size, r + 1);
            if (r === size - 1) line(c, size, c + 1, size);
        }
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
            frames[i].classList.toggle('selected', i === selected && !lit.has(i));
            frames[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            frames[i].classList.toggle('error', errors.has(i));
            glyphs[i].parentNode.style.display = marks[i] === 1 ? '' : 'none';
            dots[i].style.display = marks[i] === 2 ? '' : 'none';
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            const label = `${Math.floor(i / size) + 1}行${(i % size) + 1}列 領域${regions[i] + 1} ${['空き', '星', '点（星なし）'][marks[i]]}`;
            rects[i].setAttribute('aria-label', label);
        }
        const solvedNow = Boolean(decoration.solved);
        if (prevMarks) for (let i = 0; i < n; i++) if (prevMarks[i] !== marks[i] && marks[i] === 1) Motion.popIn(glyphs[i], { duration: 220 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevMarks = marks.slice();
        root.classList.toggle('solved', solvedNow);
    };

    const next = (cell) => (state.marks[cell] + 1) % 3;
    const set = (cell, value) => {
        if (readOnly || decoration.solved || cell < 0) return;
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
        else if (selected >= 0 && (event.key === 's' || event.key === 'S')) set(selected, 1);
        else if (selected >= 0 && (event.key === 'x' || event.key === 'X')) set(selected, 2);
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
            if (options.highlight?.length) selected = options.highlight[0];
            if (options.errors?.length) {
                note.textContent = '！のマスは、いまの時点でまちがいです（星が隣りあう・行や列や領域の星が多すぎる）';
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
