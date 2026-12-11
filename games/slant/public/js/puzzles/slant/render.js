/**
 * スラントの画面
 * マスを押すたびに、／ → ＼ → 空き の順に切り替わる。キーボードは、矢印で動き、スペース・Enter で切り替え、/ で ／・\ で ＼・0 で空き
 * 色だけで区別しない：まちがいのマスは赤い破線の枠、数字を破った点は破線の円。数字がもう満たされた点は円を薄く塗る
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { geometry, clueAt, vertexCounts, violatedVertices, SLASH, BACKSLASH } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.slt { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.slt svg { display: block; touch-action: none; cursor: pointer; }
.slt .cell { fill: var(--cell-bg); stroke: var(--line); stroke-width: 1.4; }
.slt .cell.selected { stroke: var(--accent); stroke-width: 3.2; }
.slt .cell.recommended { stroke: var(--hint); stroke-width: 3.4; fill: var(--hint-fill); }
.slt .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.slt .diag { stroke: var(--ink); stroke-width: 0.13; stroke-linecap: round; pointer-events: none; }
.slt .diag.error { stroke: var(--error); }
.slt .clue-ring { fill: var(--panel); stroke: var(--ink); stroke-width: 0.04; pointer-events: none; }
.slt .clue-ring.done { fill: var(--accent-soft); }
.slt .clue-ring.bad { stroke: var(--error); stroke-width: 0.07; stroke-dasharray: 0.12 0.08; }
.slt text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.slt .clue { fill: var(--ink); font-weight: 800; }
.slt .clue.bad { fill: var(--error); }
.slt-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すたびに、／ → ＼ → 空き の順に変わります';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('slant', CSS);
    const { size, clues } = puzzle;
    const geo = geometry(size);
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevCells = null;
    let wasSolved = false;

    const root = el('div', { class: 'slt' });
    // 外側の点の円がはみ出さないように、まわりに 0.4 の余白を取る
    const pad = 0.4;
    const board = svg('svg', { viewBox: `${-pad} ${-pad} ${size + pad * 2} ${size + pad * 2}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'slt-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const lineSlash = [];
    const lineBack = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const a = svg('line', { class: 'diag', x1: x + 1, y1: y, x2: x, y2: y + 1 });
        const b = svg('line', { class: 'diag', x1: x, y1: y, x2: x + 1, y2: y + 1 });
        board.append(rect, a, b);
        rects.push(rect); lineSlash.push(a); lineBack.push(b);
    }
    const rings = new Map();
    const labels = new Map();
    for (let v = 0; v < clues.length; v++) {
        if (clueAt(puzzle, v) < 0) continue;
        const cx = v % (size + 1);
        const cy = Math.floor(v / (size + 1));
        const ring = svg('circle', { class: 'clue-ring', cx, cy, r: 0.25 });
        const text = svg('text', { class: 'clue', x: cx, y: cy + 0.015, 'font-size': 0.34 });
        text.textContent = clues[v];
        board.append(ring, text);
        rings.set(v, ring); labels.set(v, text);
    }

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : NOTE_HEIGHT + 8;
        const px = Math.max(16, Math.min((width - 4) / (size + pad * 2), (height - extra - 4) / (size + pad * 2), 62));
        board.setAttribute('width', Math.floor(px * (size + pad * 2)));
        board.setAttribute('height', Math.floor(px * (size + pad * 2)));
        note.style.width = `${Math.min(width - 4, Math.max(px * size, 300))}px`;
    });

    const paint = () => {
        const cells = state.cells;
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const bad = new Set(violatedVertices(puzzle, cells));
        for (let i = 0; i < n; i++) {
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            lineSlash[i].style.display = cells[i] === SLASH ? '' : 'none';
            lineBack[i].style.display = cells[i] === BACKSLASH ? '' : 'none';
            lineSlash[i].classList.toggle('error', errors.has(i));
            lineBack[i].classList.toggle('error', errors.has(i));
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${['空き', '／', '＼'][cells[i]]}`);
        }
        for (const [v, ring] of rings) {
            const { touch, empty } = vertexCounts(size, cells, v);
            ring.classList.toggle('bad', bad.has(v));
            ring.classList.toggle('done', !bad.has(v) && touch === clueAt(puzzle, v) && empty === 0);
            labels.get(v).classList.toggle('bad', bad.has(v));
        }
        const solvedNow = Boolean(decoration.solved);
        if (prevCells) {
            for (let i = 0; i < n; i++) {
                if (prevCells[i] !== cells[i] && cells[i] !== 0) Motion.popIn(cells[i] === SLASH ? lineSlash[i] : lineBack[i], { duration: 180 });
            }
        }
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevCells = cells.slice();
        root.classList.toggle('solved', solvedNow);
    };

    const next = (cell) => (state.cells[cell] + 1) % 3;
    const set = (cell, value) => {
        if (readOnly || decoration.solved || cell < 0) return;
        onInput({ type: 'set', cell, value });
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
        else if (selected >= 0 && event.key === '/') set(selected, SLASH);
        else if (selected >= 0 && event.key === '\\') set(selected, BACKSLASH);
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
                note.textContent = '赤い破線のマスは、いまの時点でまちがいです（数字が合わなくなった点のまわり・斜線がつながって輪になったところ）';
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
