/**
 * タパの画面
 * マスを押すたびに、黒（塗りつぶし）→印（白で確定の目印。小さな円）→空き の順に切り替わる。数字のマスは白で、押しても動かない
 * 数字は、1つならまん中、2つなら左上と右下、3つなら上の2つと下の1つ、4つなら四隅に並べる
 * キーボードは、矢印で動き、スペース・Enter で切り替え、B で黒・W で印・0 で空き
 * 色だけで区別しない：黒は塗りつぶし、印は円、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * いまの黒だけで見たとき、まわりの黒の並びが数字と合っている数字のマスは、数字の下に線を引く
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { blackOf, clueSatisfied } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.tapa { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.tapa svg { display: block; touch-action: none; cursor: pointer; }
.tapa .cell { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 1.6; }
.tapa .cell.black { fill: var(--ink); }
.tapa .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.tapa .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.tapa .cell.clue { fill: var(--accent-soft); }
.tapa rect { transform-box: fill-box; transform-origin: center; }
.tapa .cell.black.recommended { fill: var(--ink); }
.tapa .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.tapa text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.tapa .digit { fill: var(--ink); font-weight: 700; }
.tapa .ring { fill: none; stroke: var(--accent-strong); stroke-width: 2.4; pointer-events: none; }
.tapa .bang { fill: var(--error); font-weight: 800; }
.tapa .okline { stroke: var(--ink-faint); stroke-width: 2.2; stroke-linecap: round; pointer-events: none; }
.tapa.solved .okline { display: none; }
.tapa-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
// 数字の並べ方：数字の個数ごとの、マスの中の位置（0〜1）
const DIGIT_AT = [
    [[0.5, 0.5]],
    [[0.29, 0.3], [0.71, 0.72]],
    [[0.27, 0.3], [0.73, 0.3], [0.5, 0.75]],
    [[0.27, 0.3], [0.73, 0.3], [0.27, 0.74], [0.73, 0.74]]
];
const LEGEND = 'マスを押すたびに、黒 → 印（白で確定）→ 空き の順に変わります';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('tapa', CSS);
    const { size, clues } = puzzle;
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevMarks = null;
    let wasSolved = false;

    const root = el('div', { class: 'tapa' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${size + 0.1} ${size + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'tapa-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const rings = [];
    const bangs = [];
    const lines = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const ring = svg('circle', { class: 'ring', cx: x + 0.5, cy: y + 0.5, r: 0.16, 'vector-effect': 'non-scaling-stroke' });
        const digits = svg('g', { class: 'digits' });
        const clue = clues[i];
        if (Array.isArray(clue)) {
            const k = clue.length;
            const at = DIGIT_AT[k - 1];
            const fs = k === 1 ? (size >= 9 ? 0.56 : 0.62) : k === 2 ? 0.4 : 0.34;
            clue.forEach((v, idx) => {
                const t = svg('text', { class: 'digit', x: x + at[idx][0], y: y + at[idx][1] + 0.02, 'font-size': fs });
                t.textContent = String(v);
                digits.append(t);
            });
        }
        const line = svg('line', { class: 'okline', x1: x + 0.28, x2: x + 0.72, y1: y + 0.94, y2: y + 0.94, 'vector-effect': 'non-scaling-stroke' });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.24 });
        bang.textContent = '！';
        board.append(rect, ring, digits, line, bang);
        rects.push(rect); rings.push(ring); lines.push(line); bangs.push(bang);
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
        const okClues = clueSatisfied(puzzle, blackOf(state));
        for (let i = 0; i < n; i++) {
            const black = marks[i] === 1;
            rects[i].classList.toggle('black', black);
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            rings[i].style.display = marks[i] === 2 ? '' : 'none';
            rects[i].classList.toggle('clue', Array.isArray(clues[i]));
            lines[i].style.display = okClues[i] ? '' : 'none';
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            const label = `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${Array.isArray(clues[i]) ? `数字 ${clues[i].join(' ')}（白）` : ['空き', '黒', '印（白）'][marks[i]]}`;
            rects[i].setAttribute('aria-label', label);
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
        if (readOnly || decoration.solved || cell < 0 || Array.isArray(clues[cell])) return;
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
                note.textContent = `！のマスは、いまの時点でまちがいです（数字の黒の並びが合わない・黒が2×2になる・黒がつながらない）`;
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
