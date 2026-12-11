/**
 * 計算ナンプレの画面
 * マスを押して選び、下の数字のボタン（キーボードの数字でもよい）で入れる。「メモ」にすると、候補の数字を小さく書く
 * 枠は太い線で分け、枠の左上の角に「目標の数と計算（12× など）」を置く。選んだマスの枠は色を付け、盤の下に計算の説明を出す
 * 選んだマスの行・列と、同じ数字を薄く色付けする。ヒントで光ったマスは、そのまま選ぶ
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { cageIndex, cageLabel, evaluate, OP_NAMES } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.cdk { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; width: 100%; height: 100%; }
.cdk svg { display: block; touch-action: none; cursor: pointer; }
.cdk .bg { fill: var(--cell-bg); }
.cdk .cell { fill: transparent; }
.cdk .cell.cage { fill: var(--cage-fill); }
.cdk .cell.peer { fill: var(--clue-band); }
.cdk .cell.same { fill: var(--accent-soft); }
.cdk .cell.selected { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 3; }
.cdk .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.cdk .thin { stroke: var(--line); stroke-width: 1; }
.cdk .wall { stroke: var(--ink); stroke-width: 2.6; stroke-linecap: square; pointer-events: none; }
.cdk .wall.on { stroke: var(--accent-strong); }
.cdk .frame { fill: none; stroke: var(--ink); stroke-width: 2.6; pointer-events: none; }
.cdk .labelbg { fill: var(--cell-bg); pointer-events: none; }
.cdk .label { fill: var(--ink); font-weight: 700; text-anchor: start; }
.cdk .label.on { fill: var(--accent-strong); }
.cdk text { dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.cdk text.d { text-anchor: middle; }
.cdk .value { fill: var(--accent-strong); font-weight: 600; }
.cdk .value.error { fill: var(--error); }
.cdk .note { fill: var(--ink-soft); }
.cdk.solved .frame, .cdk.solved .wall { stroke: var(--accent-strong); }
.cdk.solved .value { fill: var(--ink); }
.cdk-note { margin: 0; min-height: 2.5em; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.cdk-note.focus { color: var(--ink); font-weight: 600; }
.cdk-pad { display: flex; flex-direction: column; gap: 6px; }
.cdk-pad .row { display: flex; gap: 5px; }
.cdk-pad button { flex: 1 1 0; min-width: 0; min-height: 44px; padding: 0; border-radius: 10px; border: 1.5px solid var(--line); background: var(--panel, var(--cell-bg)); color: var(--ink); }
.cdk-pad .digit { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.cdk-pad .digit.done { color: var(--ink-faint); }
.cdk-pad .tool { font-size: 15px; font-weight: 700; }
.cdk-pad .tool[aria-pressed="true"] { background: var(--accent); border-color: var(--accent-strong); color: #fff; }
.cdk-pad.memo .digit { color: var(--accent-strong); font-size: 17px; }
.cdk-pad button:active { background: var(--accent-soft); }
`;

const PAD_GAP = 6;
const PAD_ROW = 44;
const NOTE_HEIGHT = 36;
const INSET = 0.07;      // 目標の文字を、マスの端から内側にずらす幅
const LEGEND = '太い線で囲んだ枠の数字を、角の計算（12× など）で目標の数にします';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('calcudoku', CSS);
    const { size, cages } = puzzle;
    const owner = cageIndex(puzzle);
    const n = size * size;
    const noteCols = Math.ceil(Math.sqrt(size));
    const noteRows = Math.ceil(size / noteCols);
    let state = initial;
    let decoration = {};
    let selected = -1;
    let memo = false;
    let lastHighlight = '';
    let prevGrid = null;
    let wasSolved = false;

    const root = el('div', { class: 'cdk' });
    const board = svg('svg', { viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'cdk-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    // 動かない部分：背景・マス（選択やヒントの色）・細い罫線・枠の境の太い線・目標の文字
    board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: size, height: size }));
    const cellRects = Array.from({ length: n }, (_, i) => {
        const rect = svg('rect', { class: 'cell', x: i % size, y: Math.floor(i / size), width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        return rect;
    });
    for (let k = 1; k < size; k++) {
        board.append(svg('line', { class: 'thin', x1: k, y1: 0, x2: k, y2: size, 'vector-effect': 'non-scaling-stroke' }));
        board.append(svg('line', { class: 'thin', x1: 0, y1: k, x2: size, y2: k, 'vector-effect': 'non-scaling-stroke' }));
    }
    // 枠の境：となり合うマスの枠がちがう辺に、太い線を引く。選んだ枠の境は、色を変えられるように枠ごとに持つ
    const walls = cages.map(() => []);
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const edge = (x1, y1, x2, y2, other) => {
            if (owner[other] === owner[i]) return;
            const line = svg('line', { class: 'wall', x1, y1, x2, y2, 'vector-effect': 'non-scaling-stroke' });
            walls[owner[i]].push(line);
            board.append(line);
        };
        if (x < size - 1) edge(x + 1, y, x + 1, y + 1, i + 1);
        if (y < size - 1) edge(x, y + 1, x + 1, y + 1, i + size);
    }
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: size, height: size, 'vector-effect': 'non-scaling-stroke' }));
    // 目標は、枠の左上のマス（上の行の左端）の角に、地色の板を敷いて置く
    const labelFont = 0.3;
    const labelTexts = cages.map(cage => {
        const cell = Math.min(...cage.cells);
        const x = (cell % size) + INSET;
        const y = Math.floor(cell / size) + INSET;
        const text = cageLabel(cage);
        const w = labelFont * 0.62 * text.length + 0.07;
        board.append(svg('rect', { class: 'labelbg', x: x - 0.02, y: y - 0.02, width: w, height: labelFont + 0.04, rx: 0.04 }));
        const node = svg('text', { class: 'label', x: x + 0.015, y: y + labelFont / 2 + 0.01, 'font-size': labelFont });
        node.textContent = text;
        board.append(node);
        return node;
    });
    const textLayer = svg('g');
    board.append(textLayer);

    // 数字のボタン（1 行に全部）と、「メモ」「消す」
    const digitButtons = Array.from({ length: size }, (_, i) => el('button', { type: 'button', class: 'digit', 'data-digit': i + 1, 'aria-label': `${i + 1} を入れる` }, [String(i + 1)]));
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'memo' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool', 'data-tool': 'erase' }, ['消す']);
    const pad = el('div', { class: 'cdk-pad' }, [el('div', { class: 'row' }, digitButtons), el('div', { class: 'row' }, [memoButton, eraseButton])]);
    if (!readOnly) root.append(pad);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : PAD_ROW * 2 + 6 + PAD_GAP * 2 + NOTE_HEIGHT;
        const cell = Math.max(16, Math.floor(Math.min((width - 4) / size, (height - extra - 4) / size, 64)));
        board.setAttribute('width', cell * size);
        board.setAttribute('height', cell * size);
        pad.style.width = `${Math.min(width - 4, Math.max(cell * size, 300))}px`;
        note.style.width = pad.style.width;
    });

    // 選んだマスの枠の説明
    const cageText = (cell) => {
        const cage = cages[owner[cell]];
        const values = cage.cells.map(c => state.values[c] || 0);
        const rest = values.filter(v => !v).length;
        const head = cage.op === '=' ? `1マスの枠です。${cage.target} が入ります` : `この枠は ${OP_NAMES[cage.op]}で ${cage.target}（${cage.cells.length}マス）`;
        if (!rest) {
            if (cage.op === '=') return head;
            const result = evaluate(cage.op, values);
            return `${head}。いまの計算は ${result ?? '合わない数'} で、${result === cage.target ? '合っています' : '合っていません'}`;
        }
        if (cage.op === '+') {
            const sum = values.reduce((s, v) => s + v, 0);
            return `${head}。いま ${sum}、のこり ${rest} マスで ${cage.target - sum} です`;
        }
        return cage.op === '=' ? head : `${head}。のこり ${rest} マスです`;
    };

    const paint = () => {
        const grid = state.values.map(v => v || 0);
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const row = selected >= 0 ? Math.floor(selected / size) : -1;
        const col = selected >= 0 ? selected % size : -1;
        const sameDigit = selected >= 0 ? grid[selected] : 0;
        const activeCage = selected >= 0 ? owner[selected] : -1;
        cellRects.forEach((rect, i) => {
            const inCage = activeCage >= 0 && owner[i] === activeCage;
            rect.classList.toggle('recommended', lit.has(i));
            rect.classList.toggle('selected', i === selected && !lit.has(i));
            rect.classList.toggle('cage', inCage && i !== selected);
            rect.classList.toggle('peer', selected >= 0 && !inCage && (Math.floor(i / size) === row || i % size === col));
            rect.classList.toggle('same', Boolean(sameDigit) && grid[i] === sameDigit && i !== selected);
        });
        walls.forEach((lines, k) => lines.forEach(line => line.classList.toggle('on', k === activeCage)));
        labelTexts.forEach((text, k) => text.classList.toggle('on', k === activeCage));
        note.textContent = selected >= 0 ? cageText(selected) : LEGEND;
        note.classList.toggle('focus', selected >= 0);

        const texts = [];
        const fresh = [];
        for (let i = 0; i < n; i++) {
            const x = (i % size) + 0.5;
            const y = Math.floor(i / size) + 0.5;
            if (grid[i]) {
                const text = svg('text', { class: `d value${errors.has(i) ? ' error' : ''}`, x: x + 0.04, y: y + 0.12, 'font-size': 0.56 });
                text.textContent = String(grid[i]);
                texts.push(text);
                if (prevGrid && prevGrid[i] !== grid[i]) fresh.push(text);
                continue;
            }
            const notes = state.notes[i];
            if (!notes) continue;
            // メモは、目標の文字をよけて、マスの下のほうに並べる
            const left = (i % size) + 0.1;
            const top = Math.floor(i / size) + 0.34;
            for (let d = 1; d <= size; d++) {
                if (!(notes & (1 << d))) continue;
                const k = d - 1;
                const text = svg('text', {
                    class: 'd note',
                    x: left + (((k % noteCols) + 0.5) / noteCols) * 0.82,
                    y: top + ((Math.floor(k / noteCols) + 0.5) / noteRows) * 0.58,
                    'font-size': 0.23
                });
                text.textContent = String(d);
                texts.push(text);
            }
        }
        textLayer.replaceChildren(...texts);
        fresh.forEach(text => Motion.popIn(text, { duration: 240 }));
        prevGrid = grid;
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        // 数字を全部置き終えたボタンは薄くする
        const counts = new Array(size + 1).fill(0);
        grid.forEach(d => { counts[d]++; });
        digitButtons.forEach((button, i) => button.classList.toggle('done', counts[i + 1] >= size));
        pad.classList.toggle('memo', memo);
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    const enter = (digit) => {
        if (readOnly || decoration.solved || selected < 0) return;
        if (digit && memo && !state.values[selected]) onInput({ type: 'note', cell: selected, value: digit });
        else if (digit && state.values[selected] === digit) onInput({ type: 'set', cell: selected, value: 0 });
        else onInput({ type: 'set', cell: selected, value: digit });
    };
    const select = (cell) => {
        selected = cell;
        paint();
    };
    const setMemo = (on) => {
        memo = on;
        memoButton.setAttribute('aria-pressed', String(memo));
        paint();
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0) return;
        const cell = cellAt(board.getBoundingClientRect(), size, size, event.clientX, event.clientY);
        if (cell < 0) return;
        event.preventDefault();
        select(cell);
    });
    digitButtons.forEach((button, i) => button.addEventListener('click', () => enter(i + 1)));
    eraseButton.addEventListener('click', () => enter(0));
    memoButton.addEventListener('click', () => setMemo(!memo));

    // キーボード：数字で入れる・0 や Backspace で消す・矢印で動く・M でメモの切り替え
    const onKey = (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? '')) return;
        if (!root.isConnected || decoration.solved) return;
        const moves = { ArrowUp: -size, ArrowDown: size, ArrowLeft: -1, ArrowRight: 1 };
        if (/^[1-9]$/.test(event.key) && Number(event.key) <= size) enter(Number(event.key));
        else if (['0', 'Backspace', 'Delete'].includes(event.key)) enter(0);
        else if (event.key === 'm' || event.key === 'M') setMemo(!memo);
        else if (moves[event.key]) {
            if (selected < 0) select(0);
            else {
                const next = selected + moves[event.key];
                const sameRow = Math.abs(moves[event.key]) === 1 ? Math.floor(next / size) === Math.floor(selected / size) : true;
                if (next >= 0 && next < n && sameRow) select(next);
            }
        } else return;
        event.preventDefault();
    };
    if (!readOnly) document.addEventListener('keydown', onKey);

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            const highlight = (options.highlight ?? []).join(',');
            if (highlight !== lastHighlight && options.highlight?.length === 1) selected = options.highlight[0];
            lastHighlight = highlight;
            paint();
        },
        destroy() {
            stopObserving();
            document.removeEventListener('keydown', onKey);
            root.remove();
        }
    };
}
