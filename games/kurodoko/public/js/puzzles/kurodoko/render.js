/**
 * クロドコの画面
 * マスを押すたびに、黒（塗りつぶし）→印（白で確定の目印。小さな円）→空き の順に切り替わる。数字のマスは白で、押しても動かない
 * キーボードは、矢印で動き、スペース・Enter で切り替え、B で黒・W で印・0 で空き
 * 色だけで区別しない：黒は塗りつぶし、印は円、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * いまの黒だけで見たとき、見える数が数字と合っている数字のマスは、数字の下に線を引く
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { blackOf, visibleCounts } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.kuro { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.kuro svg { display: block; touch-action: none; cursor: pointer; }
.kuro .cell { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 1.6; }
.kuro .cell.black { fill: var(--ink); }
.kuro .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.kuro .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.kuro .cell.clue { fill: var(--accent-soft); }
.kuro rect { transform-box: fill-box; transform-origin: center; }
.kuro .cell.black.recommended { fill: var(--ink); }
.kuro .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.kuro text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.kuro .digit { fill: var(--ink); font-weight: 700; }
.kuro .ring { fill: none; stroke: var(--accent-strong); stroke-width: 2.4; pointer-events: none; }
.kuro .bang { fill: var(--error); font-weight: 800; }
.kuro .okline { stroke: var(--ink-faint); stroke-width: 2.2; stroke-linecap: round; pointer-events: none; }
.kuro.solved .okline { display: none; }
.kuro-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すたびに、黒 → 印（白で確定）→ 空き の順に変わります';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('kurodoko', CSS);
    const { size, grid } = puzzle;
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevMarks = null;
    let wasSolved = false;

    const root = el('div', { class: 'kuro' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${size + 0.1} ${size + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'kuro-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const texts = [];
    const rings = [];
    const bangs = [];
    const lines = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const ring = svg('circle', { class: 'ring', cx: x + 0.5, cy: y + 0.5, r: 0.16, 'vector-effect': 'non-scaling-stroke' });
        const text = svg('text', { class: 'digit', x: x + 0.5, y: y + 0.53, 'font-size': grid[i] >= 10 ? 0.44 : size >= 9 ? 0.52 : 0.58 });
        text.textContent = grid[i] > 0 ? String(grid[i]) : '';
        const line = svg('line', { class: 'okline', x1: x + 0.36, x2: x + 0.64, y1: y + 0.86, y2: y + 0.86, 'vector-effect': 'non-scaling-stroke' });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.24 });
        bang.textContent = '！';
        board.append(rect, ring, text, line, bang);
        rects.push(rect); rings.push(ring); texts.push(text); lines.push(line); bangs.push(bang);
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
        const counts = visibleCounts(puzzle, blackOf(state));
        for (let i = 0; i < n; i++) {
            const black = marks[i] === 1;
            rects[i].classList.toggle('black', black);
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            rings[i].style.display = marks[i] === 2 ? '' : 'none';
            rects[i].classList.toggle('clue', grid[i] > 0);
            lines[i].style.display = grid[i] > 0 && counts[i] === grid[i] ? '' : 'none';
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            const label = `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${grid[i] > 0 ? `数字 ${grid[i]}（白）` : ['空き', '黒', '印（白）'][marks[i]]}`;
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
        if (readOnly || decoration.solved || cell < 0 || grid[cell] > 0) return;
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
                note.textContent = `！のマスは、いまの時点でまちがいです（黒が隣りあう・数字に届かない・数字を超えている・白がつながらない）`;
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
