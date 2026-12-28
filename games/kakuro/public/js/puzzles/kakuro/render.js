/**
 * カックロの画面
 * 白いマスを押して選び、下の数字のボタンで入れる。「メモ」にすると、候補の数字を小さく書く（数字のあるマスは変えない）
 * 「メモ」と「消す」の間に、選んだマスのよこ・たての和の組み合わせ（書いた数字を含むもの）を出す
 * 黒いマスには斜線を引き、右上によこの和、左下にたての和を書く。選んだマスのよこ・たての続きを薄く色付けし、和が合った続きの数字は薄くする
 * ヒントで光ったマスは、そのまま選ぶ
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { layout, combosOf, digitsOf } from './logic.js';

// 横向きの低い画面では、盤を高さいっぱいに広げて、ボタンを盤の右に置く
const SIDE_QUERY = '(orientation: landscape) and (max-height: 500px)';
const SIDE_WIDTH = 220;
const SIDE_GAP = 12;

const CSS = `
.kkr { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.kkr svg { display: block; touch-action: none; cursor: pointer; }
.kkr .white { fill: var(--cell-bg); }
.kkr .white.peer { fill: var(--clue-band); }
.kkr .white.selected { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 3; }
.kkr .white.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.kkr .black { fill: var(--ink-soft); }
.kkr .slash { stroke: var(--cell-bg); stroke-opacity: .55; stroke-width: 1; }
.kkr .grid { stroke: var(--ink); stroke-width: 1; fill: none; }
.kkr .frame { fill: none; stroke: var(--ink); stroke-width: 2.5; }
.kkr text { font-variant-numeric: tabular-nums; pointer-events: none; }
.kkr .sum { fill: var(--cell-bg); font-weight: 700; dominant-baseline: central; }
.kkr .sum.done { fill-opacity: .45; }
.kkr .sum.active { fill: #fff; }
.kkr .value { fill: var(--accent-strong); font-weight: 600; text-anchor: middle; dominant-baseline: central; }
.kkr .value.enter { animation: value-in calc(.18s * var(--motion-scale, 1)) ease-out; transform-box: fill-box; transform-origin: center; }
@keyframes value-in { from { opacity: 0; transform: scale(.5); } }
.kkr .value.error { fill: var(--error); }
.kkr .note { fill: var(--ink-soft); text-anchor: middle; dominant-baseline: central; }
.kkr.solved .frame { stroke: var(--accent-strong); }
.kkr.solved .value { fill: var(--ink); }
.kkr-pad { display: flex; flex-direction: column; gap: 6px; }
.kkr-pad .row { display: flex; gap: 5px; }
.kkr-pad button { flex: 1 1 0; min-width: 0; min-height: 44px; padding: 0; border-radius: 10px; border: 1.5px solid var(--line); background: var(--panel, var(--cell-bg)); color: var(--ink); }
.kkr-pad .digit { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.kkr-pad .tool { flex: 0 0 64px; font-size: 15px; font-weight: 700; }
.kkr-pad .combos { flex: 1 1 0; min-width: 0; height: 44px; display: flex; flex-direction: column; justify-content: center; font-size: 12px; line-height: 14px; text-align: center; color: var(--ink-soft); font-variant-numeric: tabular-nums; overflow: hidden; }
.kkr-pad .combos span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kkr-pad .combos.warn { color: var(--error); font-weight: 700; }
.kkr-pad .tool[aria-pressed="true"] { background: var(--accent); border-color: var(--accent-strong); color: #fff; }
.kkr-pad.memo .digit { color: var(--accent-strong); font-size: 17px; }
.kkr-pad button:active { background: var(--accent-soft); }
.kkr.side { display: grid; grid-template-columns: auto ${SIDE_WIDTH}px; grid-auto-rows: auto; place-content: center; align-items: center; column-gap: ${SIDE_GAP}px; row-gap: 6px; }
.kkr.side svg { grid-column: 1; grid-row: 1; }
.kkr.side > :not(svg) { grid-column: 2; }
.kkr.side .kkr-pad .row:first-child { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
`;

const PAD_GAP = 10;
const PAD_ROW = 44;
const COMBOS_SHOWN = 4; // 組み合わせがこれより多ければ、数と、必ず入る数字だけを出す
const MEMO_ON_VALUE = ['数字があります。', '「消す」のあとでメモ'];

// 続きの和の組み合わせ（もう書いた数字を含むものだけ）を1行にする
function comboLine(run, values) {
    const used = run.cells.reduce((bits, cell) => (values[cell] ? bits | (1 << values[cell]) : bits), 0);
    const combos = combosOf(run.cells.length, run.sum).filter(combo => (combo & used) === used);
    const head = `${run.dir === 'right' ? 'よこ' : 'たて'}${run.sum}：`;
    if (!combos.length) return `${head}合わない`;
    if (combos.length <= COMBOS_SHOWN) return head + combos.map(combo => digitsOf(combo).join('')).join(' ');
    const sure = digitsOf(combos.reduce((a, b) => a & b));
    return `${head}${combos.length}通り${sure.length ? `（必ず ${sure.join('')}）` : ''}`;
}

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('kakuro', CSS);
    const { width: w, height: h, clues } = puzzle;
    const { runs, cellRuns } = layout(puzzle);
    let state = initial;
    let decoration = {};
    let prevValues = null; // 前に描いた数字（新しく入れた数字だけを軽く現れさせる）
    let selected = -1;
    let memo = false;
    let lastHighlight = '';
    let warning = false; // 数字のあるマスをメモで押した（次にマスを選ぶ・数字が変わるまで出す）

    const root = el('div', { class: 'kkr' });
    const board = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);

    // 動かない部分：白いマス（選択やヒントの色）・黒いマスと斜線・罫線
    const cellRects = clues.map((clue, i) => {
        const x = i % w;
        const y = Math.floor(i / w);
        const rect = svg('rect', { class: clue ? 'black' : 'white', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        if (clue && (clue[0] || clue[1])) board.append(svg('line', { class: 'slash', x1: x, y1: y, x2: x + 1, y2: y + 1, 'vector-effect': 'non-scaling-stroke' }));
        return rect;
    });
    for (let k = 1; k < w; k++) board.append(svg('line', { class: 'grid', x1: k, y1: 0, x2: k, y2: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let k = 1; k < h; k++) board.append(svg('line', { class: 'grid', x1: 0, y1: k, x2: w, y2: k, 'vector-effect': 'non-scaling-stroke' }));
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: w, height: h, 'vector-effect': 'non-scaling-stroke' }));

    // 和の数字（run ごとに1つ。よこは右上、たては左下）
    const sumTexts = runs.map(run => {
        const x = run.clue % w;
        const y = Math.floor(run.clue / w);
        const text = run.dir === 'right'
            ? svg('text', { class: 'sum', x: x + 0.93, y: y + 0.36, 'font-size': 0.34, 'text-anchor': 'end' })
            : svg('text', { class: 'sum', x: x + 0.07, y: y + 0.8, 'font-size': 0.34, 'text-anchor': 'start' });
        text.textContent = String(run.sum);
        board.append(text);
        return text;
    });
    const textLayer = svg('g');
    board.append(textLayer);

    // 数字のボタン（1 行に 1〜9）と、「メモ」「消す」
    const digitButtons = Array.from({ length: 9 }, (_, i) => el('button', { type: 'button', class: 'digit', 'data-digit': i + 1, 'aria-label': `${i + 1} を入れる` }, [String(i + 1)]));
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'memo' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool', 'data-tool': 'erase' }, ['消す']);
    const combos = el('div', { class: 'combos', 'aria-live': 'polite' });
    const pad = el('div', { class: 'kkr-pad' }, [el('div', { class: 'row' }, digitButtons), el('div', { class: 'row' }, [memoButton, combos, eraseButton])]);
    if (!readOnly) root.append(pad);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const padHeight = readOnly ? 0 : PAD_ROW * 2 + 6 + PAD_GAP;
        const side = !readOnly && !!globalThis.matchMedia?.(SIDE_QUERY).matches;
        root.classList.toggle('side', side);
        const boxWidth = side ? width - SIDE_WIDTH - SIDE_GAP : width;
        const cell = Math.max(16, Math.floor(Math.min((boxWidth - 4) / w, (height - (side ? 0 : padHeight) - 4) / h, 60)));
        board.setAttribute('width', cell * w);
        board.setAttribute('height', cell * h);
        pad.style.width = `${side ? SIDE_WIDTH : Math.min(width - 4, Math.max(cell * w, 300))}px`;
    });

    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const activeRuns = new Set(selected >= 0 ? cellRuns[selected].filter(r => r >= 0) : []);
        const peers = new Set([...activeRuns].flatMap(r => runs[r].cells));
        cellRects.forEach((rect, i) => {
            if (clues[i]) return;
            rect.classList.toggle('recommended', lit.has(i));
            rect.classList.toggle('selected', i === selected && !lit.has(i));
            rect.classList.toggle('peer', peers.has(i) && i !== selected);
        });
        runs.forEach((run, r) => {
            const digits = run.cells.map(cell => state.values[cell]);
            const done = digits.every(Boolean) && new Set(digits).size === digits.length && digits.reduce((a, b) => a + b, 0) === run.sum;
            sumTexts[r].classList.toggle('done', done);
            sumTexts[r].classList.toggle('active', activeRuns.has(r));
        });
        const texts = [];
        clues.forEach((clue, i) => {
            if (clue) return;
            const x = (i % w) + 0.5;
            const y = Math.floor(i / w) + 0.5;
            if (state.values[i]) {
                const entered = prevValues && prevValues[i] !== state.values[i];
                const text = svg('text', { class: `value${errors.has(i) ? ' error' : ''}${entered ? ' enter' : ''}`, x, y: y + 0.03, 'font-size': 0.62 });
                text.textContent = String(state.values[i]);
                texts.push(text);
                return;
            }
            const notes = state.notes[i];
            if (!notes) return;
            for (let d = 1; d <= 9; d++) {
                if (!(notes & (1 << d))) continue;
                const k = d - 1;
                const text = svg('text', { class: 'note', x: (i % w) + ((k % 3) + 0.5) / 3, y: Math.floor(i / w) + (Math.floor(k / 3) + 0.5) / 3 + 0.02, 'font-size': 0.32 });
                text.textContent = String(d);
                texts.push(text);
            }
        });
        textLayer.replaceChildren(...texts);
        pad.classList.toggle('memo', memo);
        const lines = warning ? MEMO_ON_VALUE : [...activeRuns].map(r => comboLine(runs[r], state.values));
        combos.replaceChildren(...lines.map(text => el('span', { text })));
        combos.classList.toggle('warn', warning);
        root.classList.toggle('solved', Boolean(decoration.solved));
        prevValues = state.values.slice();
    };

    const enter = (digit) => {
        if (readOnly || decoration.solved || selected < 0 || clues[selected]) return;
        // メモのまま数字のあるマスで押しても、数字は置き換えない
        if (digit && memo && state.values[selected]) {
            warning = true;
            paint();
        } else if (digit && memo) onInput({ type: 'note', cell: selected, value: digit });
        else if (digit && state.values[selected] === digit) onInput({ type: 'set', cell: selected, value: 0 });
        else onInput({ type: 'set', cell: selected, value: digit });
    };
    const select = (cell) => {
        selected = cell;
        warning = false;
        paint();
    };
    const setMemo = (on) => {
        memo = on;
        warning = false;
        memoButton.setAttribute('aria-pressed', String(memo));
        paint();
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0) return;
        const cell = cellAt(board.getBoundingClientRect(), w, h, event.clientX, event.clientY);
        if (cell < 0 || clues[cell]) return;
        event.preventDefault();
        select(cell);
    });
    digitButtons.forEach((button, i) => button.addEventListener('click', () => enter(i + 1)));
    eraseButton.addEventListener('click', () => enter(0));
    memoButton.addEventListener('click', () => setMemo(!memo));

    paint();
    return {
        update(next, options = {}) {
            if (next !== state) warning = false;
            state = next;
            decoration = options;
            // ヒントで光ったマスが1つなら、そのマスを選んでおく（すぐ数字を入れられるように）
            const highlight = (options.highlight ?? []).join(',');
            if (highlight !== lastHighlight && options.highlight?.length === 1) selected = options.highlight[0];
            lastHighlight = highlight;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
