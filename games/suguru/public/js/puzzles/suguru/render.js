/**
 * スグルの画面
 * マスを押して選び、盤の下の数字のボタンで入れる（同じ数字をもう一度押すと消える。「消す」ボタンもある）。はじめからある数字のマスは、色がついていて動かない
 * ブロックの境目は太い線。ボタンは、選んだマスのブロックの大きさまで（3マスのブロックなら 1〜3）だけ押せる
 * キーボードは、矢印で動き、数字キーで入れ、0・Backspace・Delete で消す
 * 色だけで区別しない：まちがいは赤い破線の枠と「！」、ヒントは太い枠、最初の数字は色つきの地と太字
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { geometry, MAX_BLOCK } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.sg { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.sg svg { display: block; touch-action: none; cursor: pointer; }
.sg .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1; }
.sg .cell.clue { fill: var(--accent-soft); }
.sg .edge { stroke: var(--ink); stroke-width: 3.2; stroke-linecap: square; pointer-events: none; }
.sg .frame { fill: none; stroke: var(--ink); stroke-width: 3.2; pointer-events: none; }
.sg .mark { fill: none; pointer-events: none; }
.sg .mark.selected { stroke: var(--accent); stroke-width: 3.4; }
.sg .mark.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.sg .mark.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.sg text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.sg .digit { fill: var(--accent-strong); font-weight: 600; }
.sg .digit.given { fill: var(--ink); font-weight: 800; }
.sg .bang { fill: var(--error); font-weight: 800; }
.sg-pad { display: flex; gap: 6px; justify-content: center; }
.sg-pad button { min-width: 44px; height: 44px; padding: 0 8px; border: 1.5px solid var(--ink-faint); border-radius: 10px; background: var(--cell-bg); color: var(--ink); font: inherit; font-size: 20px; font-weight: 700; cursor: pointer; }
.sg-pad button.erase { font-size: 14px; font-weight: 600; }
.sg-pad button:disabled { opacity: .35; cursor: default; }
.sg-pad button:not(:disabled):active { background: var(--accent-soft); }
.sg-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const PAD_HEIGHT = 44;
const LEGEND = 'マスを選んで、下のボタンで数字を入れます';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('suguru', CSS);
    const { size, blocks, givens } = puzzle;
    const geo = geometry(puzzle);
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevValues = null;
    let wasSolved = false;

    const root = el('div', { class: 'sg' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${size + 0.1} ${size + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'sg-note', 'aria-live': 'polite' }, [LEGEND]);
    const pad = el('div', { class: 'sg-pad' });
    const buttons = [];
    if (!readOnly) {
        for (let v = 1; v <= MAX_BLOCK; v++) {
            const button = el('button', { type: 'button', 'data-value': v, 'aria-label': `${v} を入れる` }, [String(v)]);
            buttons.push(button);
            pad.append(button);
        }
        const erase = el('button', { type: 'button', class: 'erase', 'data-value': 0, 'aria-label': '数字を消す' }, ['消す']);
        buttons.push(erase);
        pad.append(erase);
        root.append(pad, note);
    }

    const rects = [];
    const marks = [];
    const texts = [];
    const bangs = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        rects.push(svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i }));
    }
    board.append(...rects);
    // ブロックの境目（となりのマスとブロックがちがうところ）と、外枠
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        if (x < size - 1 && blocks[i] !== blocks[i + 1]) {
            board.append(svg('line', { class: 'edge', x1: x + 1, x2: x + 1, y1: y, y2: y + 1, 'vector-effect': 'non-scaling-stroke' }));
        }
        if (y < size - 1 && blocks[i] !== blocks[i + size]) {
            board.append(svg('line', { class: 'edge', x1: x, x2: x + 1, y1: y + 1, y2: y + 1, 'vector-effect': 'non-scaling-stroke' }));
        }
    }
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: size, height: size, 'vector-effect': 'non-scaling-stroke' }));
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const mark = svg('rect', { class: 'mark', x: x + 0.07, y: y + 0.07, width: 0.86, height: 0.86, 'vector-effect': 'non-scaling-stroke' });
        const text = svg('text', { class: 'digit', x: x + 0.5, y: y + 0.53, 'font-size': size >= 7 ? 0.56 : 0.62 });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.24 });
        bang.textContent = '！';
        board.append(mark, text, bang);
        marks.push(mark); texts.push(text); bangs.push(bang);
    }

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : NOTE_HEIGHT + PAD_HEIGHT + 16;
        const px = Math.max(16, Math.min((width - 4) / (size + 0.1), (height - extra - 4) / (size + 0.1), 62));
        board.setAttribute('width', Math.floor(px * (size + 0.1)));
        board.setAttribute('height', Math.floor(px * (size + 0.1)));
        note.style.width = `${Math.min(width - 4, Math.max(px * size, 300))}px`;
    });

    const paint = () => {
        const values = state.values;
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        for (let i = 0; i < n; i++) {
            rects[i].classList.toggle('clue', givens[i] > 0);
            marks[i].classList.toggle('selected', i === selected && !lit.has(i));
            marks[i].classList.toggle('recommended', lit.has(i));
            marks[i].classList.toggle('error', errors.has(i));
            texts[i].textContent = values[i] > 0 ? String(values[i]) : '';
            texts[i].classList.toggle('given', givens[i] > 0);
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            const label = `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${givens[i] > 0 ? `最初の数字 ${givens[i]}` : values[i] > 0 ? `数字 ${values[i]}` : '空き'}（ブロック ${geo.cap[i]} マス）`;
            rects[i].setAttribute('aria-label', label);
        }
        const solvedNow = Boolean(decoration.solved);
        if (prevValues) for (let i = 0; i < n; i++) if (prevValues[i] !== values[i] && values[i] > 0) Motion.popIn(texts[i], { duration: 200 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevValues = values.slice();
        root.classList.toggle('solved', solvedNow);
        // 数字のボタン：選んだマスのブロックの大きさまで
        const cap = selected >= 0 ? geo.cap[selected] : 0;
        for (const button of buttons) {
            const v = Number(button.dataset.value);
            button.disabled = selected < 0 || decoration.solved || (v > cap) || (v === 0 && !values[selected]);
        }
    };

    const set = (cell, value) => {
        if (readOnly || decoration.solved || cell < 0 || givens[cell] > 0) return;
        if (value > geo.cap[cell]) return;
        onInput({ type: 'set', cell, value: state.values[cell] === value ? 0 : value });
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0) return;
        const target = event.target;
        if (target.dataset?.cell === undefined) return;
        event.preventDefault();
        const cell = Number(target.dataset.cell);
        selected = givens[cell] > 0 ? -1 : cell;
        paint();
    });

    pad.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (!button || button.disabled || selected < 0) return;
        const value = Number(button.dataset.value);
        if (value === 0) onInput({ type: 'set', cell: selected, value: 0 });
        else set(selected, value);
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
        } else if (selected >= 0 && /^[1-9]$/.test(event.key)) set(selected, Number(event.key));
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
            if (options.highlight?.length) selected = givens[options.highlight[0]] > 0 ? selected : options.highlight[0];
            if (options.errors?.length) {
                note.textContent = '！のマスは、いまの時点でまちがいです（同じブロックか、まわり8マスに、同じ数字があります）';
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
