/**
 * キラーナンプレの画面
 * マスを押して選び、下の数字のボタンで入れる。「メモ」にすると、候補の数字を小さく書く
 * ケージは点線で囲み、角に合計の小さな数字を置く。選んだマスのケージは色を付け、盤の下に「合計・いまの合計・のこり」を出す
 * 選んだマスの行・列・枠と、同じ数字を薄く色付けする。ヒントで光ったマスは、そのまま選ぶ
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { geometry, filledGrid, cageIndex, errorReason, restText, cageLabel, cageKind, cageBroken } from './logic.js';
import * as Motion from '../../motion/motion.js';

// 横向きの低い画面では、盤を高さいっぱいに広げて、ボタンを盤の右に置く
const SIDE_QUERY = '(orientation: landscape) and (max-height: 500px)';
const SIDE_WIDTH = 220;
const SIDE_GAP = 12;

const CSS = `
.kls { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; width: 100%; height: 100%; }
.kls svg { display: block; touch-action: none; cursor: pointer; }
.kls .bg { fill: var(--cell-bg); }
.kls .cell { fill: transparent; }
.kls .cell.cage { fill: var(--cage-fill); }
.kls .cell.peer { fill: var(--clue-band); }
.kls .cell.same { fill: var(--accent-soft); }
.kls .cell.selected { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 3; }
.kls .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.kls .thin { stroke: var(--line); stroke-width: 1; }
.kls .thick { stroke: var(--ink); stroke-width: 2; }
.kls .frame { fill: none; stroke: var(--ink); stroke-width: 2.5; }
.kls .dash { fill: none; stroke: var(--ink-soft); stroke-width: 0.045; stroke-dasharray: 0.11 0.07; stroke-linecap: round; pointer-events: none; }
.kls .dash.on { stroke: var(--accent-strong); stroke-width: 0.065; }
.kls .sumbg { fill: var(--cell-bg); pointer-events: none; }
.kls .sum { fill: var(--ink); font-weight: 700; text-anchor: start; }
.kls .sum.on { fill: var(--accent-strong); }
.kls text { dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.kls text.d { text-anchor: middle; }
.kls .given { fill: var(--ink); font-weight: 800; }
.kls .value { fill: var(--accent-strong); font-weight: 600; }
.kls .value.error { fill: var(--error); }
.kls .note { fill: var(--ink-soft); }
.kls.solved .frame { stroke: var(--accent-strong); }
.kls.solved .value { fill: var(--ink); }
.kls-note { margin: 0; min-height: 2.5em; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.kls-note.focus { color: var(--ink); font-weight: 600; }
.kls-note.bad { color: var(--error); font-weight: 600; }
.kls .errmark { fill: var(--error); pointer-events: none; }
.kls-pad { display: flex; flex-direction: column; gap: 6px; }
.kls-pad .row { display: flex; gap: 5px; }
.kls-pad button { flex: 1 1 0; min-width: 0; min-height: 44px; padding: 0; border-radius: 10px; border: 1.5px solid var(--line); background: var(--panel, var(--cell-bg)); color: var(--ink); }
.kls-pad .digit { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.kls-pad .digit.done { color: var(--ink-faint); }
.kls-pad .tool { font-size: 15px; font-weight: 700; }
.kls-pad .tool[aria-pressed="true"] { background: var(--accent); border-color: var(--accent-strong); color: #fff; }
.kls-pad.memo .digit { color: var(--accent-strong); font-size: 17px; }
.kls-pad button:active { background: var(--accent-soft); }
.kls.side { display: grid; grid-template-columns: auto ${SIDE_WIDTH}px; grid-auto-rows: auto; place-content: center; align-items: center; column-gap: ${SIDE_GAP}px; row-gap: 6px; }
.kls.side svg { grid-column: 1; grid-row: 1 / span 2; }
.kls.side > :not(svg) { grid-column: 2; }
.kls.side .kls-pad .row:first-child { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
/* 高さの低い横持ち（568x320）：「メモ」「消す」を数字の右の列に置き、説明と数字が右の列の高さに収まるようにする */
@media (orientation: landscape) and (max-height: 340px) {
    .kls.side .kls-pad { display: grid; grid-template-columns: minmax(0, 3fr) minmax(44px, 1fr); }
    .kls.side .kls-pad .row:last-child { flex-direction: column; }
    .kls.side .kls-note { min-height: 0; font-size: 11px; }
}
`;

const PAD_GAP = 6;
const PAD_ROW = 44;
const NOTE_HEIGHT = 36;
const MEMO_WARN = '数字が入っています。消すとメモできます';
const INSET = 0.085;     // 点線を、マスの端から内側にずらす幅
const LEGEND = '点線で囲んだ数字の合計が、角の小さな数字です（同じケージに同じ数字は使えません）';

// ケージの外周を、内側にずらした点線の道（path の d）にする
// 外周の辺を、ケージが右手に来る向き（時計回り）につなぎ、角ごとに内側へずらす
function cageOutline(size, cells) {
    const inCage = new Set(cells);
    const next = new Map();   // 始点（"x,y"）→ 辺 { from, to, dir }
    const key = (x, y) => `${x},${y}`;
    const add = (x1, y1, x2, y2) => next.set(key(x1, y1), { x1, y1, x2, y2, dx: Math.sign(x2 - x1), dy: Math.sign(y2 - y1) });
    for (const cell of cells) {
        const x = cell % size;
        const y = Math.floor(cell / size);
        if (!inCage.has(cell - size) || y === 0) add(x, y, x + 1, y);                 // 上の辺：右へ
        if (!inCage.has(cell + 1) || x === size - 1) add(x + 1, y, x + 1, y + 1);   // 右の辺：下へ
        if (!inCage.has(cell + size) || y === size - 1) add(x + 1, y + 1, x, y + 1); // 下の辺：左へ
        if (!inCage.has(cell - 1) || x === 0) add(x, y + 1, x, y);                   // 左の辺：上へ
    }
    const paths = [];
    const used = new Set();
    for (const [startKey, first] of next) {
        if (used.has(startKey)) continue;
        const loop = [];
        let edge = first;
        while (edge && !used.has(key(edge.x1, edge.y1))) {
            used.add(key(edge.x1, edge.y1));
            loop.push(edge);
            edge = next.get(key(edge.x2, edge.y2));
        }
        const points = loop.map((e, i) => {
            const prev = loop[(i - 1 + loop.length) % loop.length];
            // 進む向きの右手（画面の下向きが +y）が内側。角のずれは、2辺の内向きの和を、(1 + 向きの内積) で割る
            const n1 = [-prev.dy, prev.dx];
            const n2 = [-e.dy, e.dx];
            const k = 1 + prev.dx * e.dx + prev.dy * e.dy;
            return [e.x1 + (INSET * (n1[0] + n2[0])) / k, e.y1 + (INSET * (n1[1] + n2[1])) / k];
        });
        paths.push(`M${points.map(p => `${p[0].toFixed(3)} ${p[1].toFixed(3)}`).join('L')}Z`);
    }
    return paths.join('');
}

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('killer-sudoku', CSS);
    const { size, boxWidth, boxHeight, givens, cages } = puzzle;
    const geo = geometry(puzzle);
    const owner = cageIndex(puzzle);
    const n = size * size;
    const noteCols = Math.ceil(Math.sqrt(size));
    const noteRows = Math.ceil(size / noteCols);
    let state = initial;
    let decoration = {};
    let selected = -1;
    let memo = false;
    let warn = false;      // メモのつもりで、数字の入ったマスを押した
    let lastHighlight = '';
    let prevGrid = null;
    let wasSolved = false;

    const root = el('div', { class: 'kls' });
    const board = svg('svg', { viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'kls-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    // 動かない部分：背景・マス（選択やヒントの色）・枠の罫線・ケージの点線と合計
    board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: size, height: size }));
    const cellRects = Array.from({ length: n }, (_, i) => {
        const rect = svg('rect', { class: 'cell', x: i % size, y: Math.floor(i / size), width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        return rect;
    });
    for (let k = 1; k < size; k++) {
        board.append(svg('line', { class: k % boxWidth ? 'thin' : 'thick', x1: k, y1: 0, x2: k, y2: size, 'vector-effect': 'non-scaling-stroke' }));
        board.append(svg('line', { class: k % boxHeight ? 'thin' : 'thick', x1: 0, y1: k, x2: size, y2: k, 'vector-effect': 'non-scaling-stroke' }));
    }
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: size, height: size, 'vector-effect': 'non-scaling-stroke' }));
    const dashes = cages.map(cage => {
        const path = svg('path', { class: 'dash', d: cageOutline(size, cage.cells) });
        board.append(path);
        return path;
    });
    // 合計は、ケージの左上のマス（上の行の左端）の角に、地色の板を敷いて置く
    const sumFont = 0.3;
    const sumTexts = cages.map(cage => {
        const first = Math.min(...cage.cells.map(c => Math.floor(c / size) * size * 2 + (c % size)));
        const cell = cage.cells.find(c => Math.floor(c / size) * size * 2 + (c % size) === first);
        const x = (cell % size) + INSET;
        const y = Math.floor(cell / size) + INSET;
        const digits = cageLabel(cage).length;
        const w = sumFont * 0.62 * digits + 0.07;
        board.append(svg('rect', { class: 'sumbg', x: x - 0.02, y: y - 0.02, width: w, height: sumFont + 0.04, rx: 0.04 }));
        const text = svg('text', { class: 'sum', x: x + 0.015, y: y + sumFont / 2 + 0.01, 'font-size': sumFont });
        text.textContent = cageLabel(cage);
        board.append(text);
        return text;
    });
    const textLayer = svg('g');
    board.append(textLayer);

    // 数字のボタン（1 行に全部）と、「メモ」「消す」
    const digitButtons = Array.from({ length: size }, (_, i) => el('button', { type: 'button', class: 'digit', 'data-digit': i + 1, 'aria-label': `${i + 1} を入れる` }, [String(i + 1)]));
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'memo' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool', 'data-tool': 'erase' }, ['消す']);
    const pad = el('div', { class: 'kls-pad' }, [el('div', { class: 'row' }, digitButtons), el('div', { class: 'row' }, [memoButton, eraseButton])]);
    if (!readOnly) root.append(pad);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : PAD_ROW * 2 + 6 + PAD_GAP * 2 + NOTE_HEIGHT;
        const side = !readOnly && !!globalThis.matchMedia?.(SIDE_QUERY).matches;
        root.classList.toggle('side', side);
        const boxWidth = side ? width - SIDE_WIDTH - SIDE_GAP : width;
        const cell = Math.max(16, Math.floor(Math.min((boxWidth - 4) / size, (height - (side ? 0 : extra) - 4) / size, 56)));
        board.setAttribute('width', cell * size);
        board.setAttribute('height', cell * size);
        pad.style.width = `${side ? SIDE_WIDTH : Math.min(width - 4, Math.max(cell * size, 300))}px`;
        note.style.width = pad.style.width;
    });

    const legend = cages.some(cage => cage.op) ? '角の数字は合計。−は2マスの差、×は積（同じケージに同じ数字は使えません）' : LEGEND;
    note.textContent = legend;

    // 選んだマスのケージの説明
    const cageText = (cell) => {
        const k = owner[cell];
        const cage = cages[k];
        const grid = filledGrid(puzzle, state.values);
        const filled = cage.cells.filter(c => grid[c]);
        const sum = filled.reduce((s, c) => s + grid[c], 0);
        const rest = cage.cells.length - filled.length;
        if (cage.op) return `このケージは${cageKind(cage)}が ${cage.sum}（${cage.cells.length}マス）。${rest ? `のこり ${rest} マス` : cageBroken(grid, cage) ? '合っていません' : '合っています'}`;
        if (!rest) return `このケージは合計 ${cage.sum}（${cage.cells.length}マス）。いまの合計は ${sum} です${sum === cage.sum ? '。合っています' : '。合っていません'}`;
        return `このケージは合計 ${cage.sum}（${cage.cells.length}マス）。${restText(cage.sum, sum, rest)}`;
    };

    const paint = () => {
        const grid = filledGrid(puzzle, state.values);
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const peers = new Set(selected >= 0 ? geo.peers[selected] : []);
        const sameDigit = selected >= 0 ? grid[selected] : 0;
        const activeCage = selected >= 0 ? owner[selected] : -1;
        cellRects.forEach((rect, i) => {
            rect.classList.toggle('recommended', lit.has(i));
            rect.classList.toggle('selected', i === selected && !lit.has(i));
            rect.classList.toggle('cage', activeCage >= 0 && owner[i] === activeCage && i !== selected);
            rect.classList.toggle('peer', peers.has(i) && !(activeCage >= 0 && owner[i] === activeCage));
            rect.classList.toggle('same', Boolean(sameDigit) && grid[i] === sameDigit && i !== selected);
        });
        dashes.forEach((path, k) => path.classList.toggle('on', k === activeCage));
        sumTexts.forEach((text, k) => text.classList.toggle('on', k === activeCage));
        const why = errors.size ? errorReason(puzzle, grid) : '';
        note.textContent = warn ? MEMO_WARN : why || (selected >= 0 ? cageText(selected) : legend);
        note.classList.toggle('focus', selected >= 0 || warn);
        note.classList.toggle('bad', !warn && Boolean(why));

        const texts = [];
        const fresh = [];
        for (let i = 0; i < n; i++) {
            const x = (i % size) + 0.5;
            const y = Math.floor(i / size) + 0.5;
            if (grid[i]) {
                const text = svg('text', { class: `d ${givens[i] ? 'given' : `value${errors.has(i) ? ' error' : ''}`}`, x: x + 0.04, y: y + 0.12, 'font-size': 0.56 });
                text.textContent = String(grid[i]);
                texts.push(text);
                // まちがいは、色だけでなく、マスの右上の三角でも示す
                if (errors.has(i) && !givens[i]) texts.push(svg('path', { class: 'errmark', d: `M${(i % size) + 0.68} ${Math.floor(i / size) + 0.11}h0.21v0.21Z` }));
                if (prevGrid && !givens[i] && prevGrid[i] !== grid[i]) fresh.push(text);
                continue;
            }
            const notes = state.notes[i];
            if (!notes) continue;
            // メモは、合計の数字をよけて、マスの下のほうに並べる
            const left = (i % size) + 0.1;
            const top = Math.floor(i / size) + 0.34;
            for (let d = 1; d <= size; d++) {
                if (!(notes & (1 << d))) continue;
                const k = d - 1;
                const text = svg('text', {
                    class: 'd note',
                    x: left + (((k % noteCols) + 0.5) / noteCols) * 0.82,
                    y: top + ((Math.floor(k / noteCols) + 0.5) / noteRows) * 0.6,
                    'font-size': 0.28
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
        if (readOnly || decoration.solved || selected < 0 || givens[selected]) return;
        // メモ中は、数字の入ったマスを書き換えない
        if (digit && memo && state.values[selected]) {
            warn = true;
            return paint();
        }
        if (digit && memo) onInput({ type: 'note', cell: selected, value: digit });
        else if (digit && state.values[selected] === digit) onInput({ type: 'set', cell: selected, value: 0 });
        else onInput({ type: 'set', cell: selected, value: digit, cageNotes: true });
    };
    const select = (cell) => {
        selected = cell;
        warn = false;
        paint();
    };
    const setMemo = (on) => {
        memo = on;
        warn = false;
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

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            warn = false;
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
