/**
 * フィルオミノの画面
 * 下の数字ボタンで書き込む数字（筆）を選び、マスを押すとその数字が入る。同じ数字のマスをもう一度押すと消える。なぞると続けて書ける
 * なぞりで書くのは空きのマスだけ、消すのは始めのマスと同じ数字だけ。指を離したときに1つの入力として送る（なぞる間は盤に仮に出す）
 * 色だけで区別しない：ヒントの数字は太い黒、自分で入れた数字は細い色つき、大きさがそろったかたまりは薄く色づけ、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * 数字の変わる境目には太い線を引く
 */

import { injectStyle, el, svg, observeSize, cellsBetween } from '../common/dom.js';
import { components, errorReason } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.fil { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.fil svg { display: block; touch-action: none; cursor: pointer; }
.fil .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1; }
.fil .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.fil .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.fil .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.fil .tint { fill: var(--accent-soft); pointer-events: none; }
.fil .edge { stroke: var(--ink); stroke-width: 2.6; stroke-linecap: square; pointer-events: none; }
.fil .frame { fill: none; stroke: var(--ink); stroke-width: 2.6; pointer-events: none; }
.fil text { text-anchor: middle; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.fil .digit { fill: var(--accent-strong); font-weight: 600; }
.fil .digit.given { fill: var(--ink); font-weight: 800; }
.fil .bang { fill: var(--error); font-weight: 800; }
.fil-pad { display: flex; gap: 4px; justify-content: center; }
.fil-pad .tool { flex: 1 1 0; min-width: 0; min-height: 44px; padding: 0; font-size: 17px; font-variant-numeric: tabular-nums; }
.fil-pad .tool.erase { flex: 1.6 1 0; font-size: 13px; }
/* 幅が足りず1列では細くなるときは、2段に分ける */
.fil-pad.two { display: grid; grid-template-columns: repeat(var(--pad-cols), minmax(0, 1fr)); }
.fil-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const PAD_HEIGHT = 44;
const PAD_WIDTH = 420;
const LEGEND = '数字ボタンを選んで、マスを押すと入ります。同じ数字をもう一度押すと消えます';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('fillomino', CSS);
    const { size, max, grid } = puzzle;
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let brush = 1;
    let stroke = null; // 押している途中 { pointer, value, target（なぞりで書き換える、いまの数字）, cells, at（指の位置） }
    let prevCells = null;
    let wasSolved = false;

    const root = el('div', { class: 'fil' });
    const view = size + 0.1;
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${view} ${view}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const pad = el('div', { class: 'fil-pad', role: 'group', 'aria-label': '書き込む数字' });
    const note = el('p', { class: 'fil-note', 'aria-live': 'polite' }, [LEGEND]);
    const padButtons = [];
    if (!readOnly) {
        for (let v = 1; v <= max; v++) {
            const button = el('button', { type: 'button', class: 'tool', 'aria-pressed': v === brush ? 'true' : 'false', 'aria-label': `数字 ${v}`, text: String(v) });
            button.addEventListener('click', () => { brush = v; syncPad(); });
            padButtons.push(button);
            pad.append(button);
        }
        const erase = el('button', { type: 'button', class: 'tool erase', 'aria-pressed': 'false', 'aria-label': '消す', text: '消す' });
        erase.addEventListener('click', () => { brush = 0; syncPad(); });
        padButtons.push(erase);
        pad.append(erase);
        root.append(pad, note);
    }
    function syncPad() {
        padButtons.forEach((button, i) => button.setAttribute('aria-pressed', (i === padButtons.length - 1 ? brush === 0 : brush === i + 1) ? 'true' : 'false'));
    }

    const rects = [];
    const tints = [];
    const texts = [];
    const bangs = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const tint = svg('rect', { class: 'tint', x, y, width: 1, height: 1 });
        const text = svg('text', { class: 'digit', x: x + 0.5, y: y + 0.52, 'font-size': size >= 9 ? 0.55 : 0.6 });
        const bang = svg('text', { class: 'bang', x: x + 0.85, y: y + 0.16, 'font-size': 0.24 });
        bang.textContent = '！';
        board.append(rect, tint);
        rects.push(rect); tints.push(tint); texts.push(text); bangs.push(bang);
    }
    // 数字の境目の線（となりあう2マスの数字がちがうところ）
    const edges = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        if (x < size - 1) {
            const line = svg('line', { class: 'edge', x1: x + 1, x2: x + 1, y1: y, y2: y + 1, 'vector-effect': 'non-scaling-stroke' });
            board.append(line);
            edges.push({ line, a: i, b: i + 1 });
        }
        if (y < size - 1) {
            const line = svg('line', { class: 'edge', x1: x, x2: x + 1, y1: y + 1, y2: y + 1, 'vector-effect': 'non-scaling-stroke' });
            board.append(line);
            edges.push({ line, a: i, b: i + size });
        }
    }
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: size, height: size, 'vector-effect': 'non-scaling-stroke' }));
    for (let i = 0; i < n; i++) board.append(texts[i], bangs[i]);

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        // 数字と「消す」を1列に並べて1つが 28px を切る幅なら、2段にする
        const two = !readOnly && (Math.min(width - 4, PAD_WIDTH) - 4 * max) / (max + 1.6) < 28;
        const extra = readOnly ? 0 : NOTE_HEIGHT + PAD_HEIGHT * (two ? 2 : 1) + (two ? 4 : 0) + 16;
        pad.classList.toggle('two', two);
        pad.style.setProperty('--pad-cols', Math.ceil((max + 1) / 2));
        const px = Math.max(16, Math.min((width - 4) / view, (height - extra - 4) / view, 62));
        const boardPx = Math.floor(px * view);
        board.setAttribute('width', boardPx);
        board.setAttribute('height', boardPx);
        pad.style.width = `${Math.min(width - 4, Math.max(boardPx, PAD_WIDTH))}px`;
        note.style.width = `${Math.min(width - 4, Math.max(boardPx, 300))}px`;
    });

    const paint = () => {
        const cells = state.cells.slice();
        stroke?.cells.forEach(cell => { cells[cell] = stroke.value; });
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const { comp, sizes, values } = components(size, cells);
        for (let i = 0; i < n; i++) {
            const v = cells[i];
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            tints[i].style.display = comp[i] >= 0 && sizes[comp[i]] === values[comp[i]] ? '' : 'none';
            texts[i].textContent = v === 0 ? '' : String(v);
            texts[i].classList.toggle('given', grid[i] !== 0);
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${v === 0 ? '空き' : v}${grid[i] ? '（ヒント）' : ''}`);
        }
        for (const { line, a, b } of edges) line.style.display = cells[a] !== 0 && cells[b] !== 0 && cells[a] !== cells[b] ? '' : 'none';
        const solvedNow = Boolean(decoration.solved);
        if (prevCells) for (let i = 0; i < n; i++) if (prevCells[i] !== cells[i] && cells[i] !== 0) Motion.popIn(texts[i], { duration: 200 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevCells = cells.slice();
        root.classList.toggle('solved', solvedNow);
    };

    // 画面の座標から、マスの番号を求める（範囲の外は -1）
    const cellFromPoint = (clientX, clientY) => {
        const rect = board.getBoundingClientRect();
        const x = ((clientX - rect.left) / rect.width) * view - 0.05;
        const y = ((clientY - rect.top) / rect.height) * view - 0.05;
        if (x < 0 || y < 0 || x >= size || y >= size) return -1;
        return Math.floor(y) * size + Math.floor(x);
    };

    // 指の位置（マスの大きさを1、左上のマスの左上を 0, 0）
    const positionOf = (event) => {
        const rect = board.getBoundingClientRect();
        return [(event.clientX - rect.left) / rect.width * view - 0.05, (event.clientY - rect.top) / rect.height * view - 0.05];
    };

    board.addEventListener('pointerdown', (event) => {
        // 2本目の指は受け付けない
        if (readOnly || decoration.solved || event.button > 0 || (stroke && !event.isPrimary)) return;
        const cell = cellFromPoint(event.clientX, event.clientY);
        if (cell < 0) return;
        event.preventDefault();
        selected = cell;
        // 筆と同じ数字のマスを押したときは消す。ヒントのマスから始めたときは、筆の数字で続ける
        const value = brush === 0 || (grid[cell] === 0 && state.cells[cell] === brush) ? 0 : brush;
        // 押したマスは置き換える。なぞった先は、書くなら空きだけ、消すなら始めと同じ数字だけ
        const cells = grid[cell] === 0 && state.cells[cell] !== value ? [cell] : [];
        stroke = { pointer: event.pointerId, value, target: value === 0 ? state.cells[cell] : 0, cells, at: positionOf(event) };
        try { board.setPointerCapture(event.pointerId); } catch { /* なくてもよい */ }
        paint();
    });
    board.addEventListener('pointermove', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても抜けないように、前の位置からの間で通ったマスを順にたどる（まとめて届く途中の位置も使う）
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const to = positionOf(point);
            for (const [x, y] of cellsBetween(...stroke.at, ...to)) {
                if (x < 0 || y < 0 || x >= size || y >= size) continue;
                selected = y * size + x;
                changed = true;
                if (grid[selected] !== 0 || state.cells[selected] !== stroke.target || stroke.target === stroke.value) continue;
                if (!stroke.cells.includes(selected)) stroke.cells.push(selected);
            }
            stroke.at = to;
        }
        if (changed) paint();
    });
    board.addEventListener('pointerup', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const { value } = stroke;
        const cells = stroke.cells.filter(cell => state.cells[cell] !== value);
        stroke = null;
        if (cells.length === 1) onInput({ type: 'set', cell: cells[0], value });
        else if (cells.length) onInput({ type: 'set', cells, value });
        paint();
    });
    board.addEventListener('pointercancel', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        stroke = null;
        paint();
    });

    paint();
    return {
        update(nextState, options = {}) {
            state = nextState;
            decoration = options;
            if (options.solved) stroke = null;
            if (options.highlight?.length) selected = options.highlight[0];
            if (options.errors?.length) note.textContent = `！のマスのかたまりは、いまの時点でまちがいです（${errorReason(puzzle, state)}）`;
            else note.textContent = LEGEND;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
