/**
 * LITS の画面
 * マスを押すたびに、塗る（黒）→印（塗らない目印。小さな円）→空き の順に切り替わる
 * キーボードは、矢印で動き、スペース・Enter で切り替え、B で塗る・W で印・0 で空き
 * 領域は、色（うすい5色）と太い線で分ける。色だけで区別しない：塗るは黒の塗りつぶし、印は円、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * 4マスの形がそろった領域には、その形の文字（L・I・T・S）を1つ出し、塗ったマスを形ごとの色にする（色覚の違いでも見分けやすい Okabe-Ito の橙・水色・緑・赤紫。形が未完成の塗りは灰色）
 * 塗ったマスの上にも、領域の境の太い線は残る（線は塗りより上に描く。灰色・形の色のどれの上でも読める濃さ）
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { judge, colorRegions, SHAPES } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.lits { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.lits svg { display: block; touch-action: none; cursor: pointer; }
.lits .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1; }
.lits .cell.c0 { fill: color-mix(in srgb, #e76f51 24%, var(--cell-bg)); }
.lits .cell.c1 { fill: color-mix(in srgb, #2a9d8f 26%, var(--cell-bg)); }
.lits .cell.c2 { fill: color-mix(in srgb, #e9c46a 40%, var(--cell-bg)); }
.lits .cell.c3 { fill: color-mix(in srgb, #5a78c8 24%, var(--cell-bg)); }
.lits .cell.c4 { fill: color-mix(in srgb, #a266b4 24%, var(--cell-bg)); }
.lits .cell.shaded { fill: #8d94a3; }
.lits .cell.shaded.sh0 { fill: #e69f00; }
.lits .cell.shaded.sh1 { fill: #56b4e9; }
.lits .cell.shaded.sh2 { fill: #009e73; }
.lits .cell.shaded.sh3 { fill: #cc79a7; }
.lits .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.lits .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.lits .cell.shaded.recommended { fill: #8d94a3; }
.lits .cell.shaded.recommended.sh0 { fill: #e69f00; }
.lits .cell.shaded.recommended.sh1 { fill: #56b4e9; }
.lits .cell.shaded.recommended.sh2 { fill: #009e73; }
.lits .cell.shaded.recommended.sh3 { fill: #cc79a7; }
.lits .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.lits rect { transform-box: fill-box; transform-origin: center; }
.lits .borders { fill: none; stroke: var(--ink); stroke-width: 3; stroke-linecap: square; pointer-events: none; }
.lits .ring { fill: none; stroke: var(--accent-strong); stroke-width: 2.4; pointer-events: none; }
.lits .bang { fill: var(--error); font-weight: 800; text-anchor: middle; pointer-events: none; }
.lits .letter { fill: var(--ink); font-weight: 800; text-anchor: middle; pointer-events: none; opacity: .9; }
.lits-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すたびに、塗る → 印（塗らない目印）→ 空き の順に変わります';
const PALETTE = 5;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('lits', CSS);
    const { size, regions } = puzzle;
    const n = size * size;
    const colors = colorRegions(puzzle, PALETTE);
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevMarks = null;
    let wasSolved = false;

    const root = el('div', { class: 'lits' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${size + 0.1} ${size + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'lits-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const rings = [];
    const bangs = [];
    const letters = new Map();
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: `cell c${colors[regions[i]]}`, x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        rects.push(rect);
    }
    // 領域の境の太い線（盤のふちも）
    let d = '';
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        if (x === 0) d += `M${x} ${y}V${y + 1}`;
        if (y === 0) d += `M${x} ${y}H${x + 1}`;
        if (x === size - 1 || regions[i] !== regions[i + 1]) d += `M${x + 1} ${y}V${y + 1}`;
        if (y === size - 1 || regions[i] !== regions[i + size]) d += `M${x} ${y + 1}H${x + 1}`;
    }
    board.append(svg('path', { class: 'borders', d, 'vector-effect': 'non-scaling-stroke' }));
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const ring = svg('circle', { class: 'ring', cx: x + 0.5, cy: y + 0.5, r: 0.15, 'vector-effect': 'non-scaling-stroke' });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.24 });
        bang.textContent = '！';
        board.append(ring, bang);
        rings.push(ring);
        bangs.push(bang);
    }
    // 形の文字：領域のいちばん小さい番号のマスに出す
    const firstCell = new Map();
    for (let i = n - 1; i >= 0; i--) firstCell.set(regions[i], i);
    for (const [r, i] of firstCell) {
        const text = svg('text', { class: 'letter', x: (i % size) + 0.5, y: Math.floor(i / size) + 0.53, 'font-size': 0.5 });
        text.style.display = 'none';
        board.append(text);
        letters.set(r, text);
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
        const marks = state.marks;
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const { regionShapes } = judge(puzzle, state);
        for (let i = 0; i < n; i++) {
            const shaded = marks[i] === 1;
            rects[i].classList.toggle('shaded', shaded);
            const code = shaded ? regionShapes[regions[i]] : -1;
            for (let k = 0; k < SHAPES.length; k++) rects[i].classList.toggle(`sh${k}`, code === k);
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            rings[i].style.display = marks[i] === 2 ? '' : 'none';
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${['空き', '塗る', '印（塗らない）'][marks[i]]}`);
        }
        for (const [r, text] of letters) {
            const code = regionShapes[r];
            text.style.display = code >= 0 ? '' : 'none';
            if (code >= 0) text.textContent = SHAPES[code];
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
            if (options.highlight?.length) selected = options.highlight[0];
            if (options.errors?.length) {
                note.textContent = '！のマスは、いまの時点でまちがいです（領域の形に合わない・2×2 になる・同じ形が隣りあう・つながらない）';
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
