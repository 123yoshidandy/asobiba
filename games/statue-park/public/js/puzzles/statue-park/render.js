/**
 * スタチューパークの画面
 * マスを押すかなぞると、下の「塗る」「・」で選んだ印を付ける（なぞったマスをまとめて。丸のマスは飛ばす）
 * 押した位置から DRAG_REACH より動くまでは、始めのマスを押したままとする（境の近くを押しても、隣まで塗らない）
 * 最初のマスがすでに同じ印なら、なぞったマスの印を消す。指を離したときに1つの入力として送る
 * 盤の下に、使うテトロミノの一覧を出す。盤の上に、その形がちょうど1つできていれば、その形は薄くなる
 */

import { injectStyle, el, svg, observeSize, cellAt, cellsBetween } from '../common/dom.js';
import { formedPieces, PAINT, DOT, EMPTY, CLUE_BLACK, CLUE_WHITE, CLUE_NONE, PIECE_NAMES } from './logic.js';
import * as Motion from '../../motion/motion.js';

// 一覧に描く形の向き（横長）
const DISPLAY = {
    I: [[0, 0], [1, 0], [2, 0], [3, 0]],
    L: [[0, 0], [1, 0], [2, 0], [0, 1]],
    O: [[0, 0], [1, 0], [0, 1], [1, 1]],
    T: [[0, 0], [1, 0], [2, 0], [1, 1]],
    S: [[1, 0], [2, 0], [0, 1], [1, 1]]
};

const CSS = `
.stp { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.stp-cells { display: grid; grid-template-columns: repeat(var(--w), var(--cell)); grid-template-rows: repeat(var(--h), var(--cell));
  box-sizing: content-box; border: 2px solid var(--ink); touch-action: none; background: var(--cell-bg); cursor: pointer; }
.stp-cell { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); position: relative; display: flex; align-items: center; justify-content: center; }
.stp-cell.last-c { border-right: none; }
.stp-cell.last-r { border-bottom: none; }
.stp-cell.black { background: var(--ink-soft); }
.stp-cell.clue-black::after { content: ''; width: 34%; height: 34%; border-radius: 50%; background: var(--cell-bg); }
.stp-cell.clue-white::after { content: ''; width: 48%; height: 48%; border-radius: 50%; border: calc(var(--cell) * .07) solid var(--ink-soft); box-sizing: border-box; }
.stp-cell.dot::after { content: ''; width: 20%; height: 20%; border-radius: 50%; background: var(--accent); }
.stp-cell.error.black { background: var(--error); }
.stp-cell.error.dot::after, .stp-cell.error.clue-white::after { background: var(--error); border-color: var(--error); }
.stp-cell.preview { box-shadow: inset 0 0 0 2px var(--accent); }
.stp-cell.recommended { box-shadow: inset 0 0 0 3px var(--hint); }
.stp-cell.black.recommended { box-shadow: inset 0 0 0 3px var(--hint), inset 0 0 0 5px var(--cell-bg); }
.stp-cell.why { outline: 2px dashed var(--hint); outline-offset: -4px; }
.stp.solved .stp-cells { border-color: var(--accent-strong); }
.stp.solved .stp-cell { border-color: transparent; }
.stp.solved .stp-cell.black { background: var(--accent-strong); }
.stp.solved .stp-cell.dot::after { display: none; }
.stp-pieces { display: flex; gap: 14px; align-items: center; justify-content: center; min-height: 28px; }
.stp-piece { display: block; }
.stp-piece rect { fill: var(--ink-soft); }
.stp-piece.done { opacity: .3; }
.stp-tools { display: flex; gap: 8px; }
.stp-tools button { min-width: 88px; min-height: 40px; }
.stp-tools .tool-icon { display: inline-block; width: 14px; height: 14px; margin-right: 6px; vertical-align: -2px; }
.stp-tools .tool-paint { background: currentColor; border-radius: 2px; }
.stp-tools .tool-dot { width: 8px; height: 8px; margin: 0 9px 1px 3px; border-radius: 50%; background: currentColor; vertical-align: 1px; }
`;

const TOOLS_HEIGHT = 50; // 「塗る」「・」の行と、その上の隙間
const PIECES_HEIGHT = 36; // 形の一覧の行と、その上の隙間
const MINI = 11; // 一覧の1マスの大きさ（px）
const DRAG_REACH = 0.4; // 押した位置からこれより動くまでは、なぞりにしない（マスの大きさを1として）

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('statue-park', CSS);
    const { width: w, height: h, clues, pieces } = puzzle;
    let state = initial;
    let decoration = {};
    let mode = PAINT;
    let stroke = null; // なぞっている途中 { cells, value, dragging, at }
    let wasSolved = false;

    const cells = clues.map((clue, i) => {
        const classes = ['stp-cell'];
        if (i % w === w - 1) classes.push('last-c');
        if (Math.floor(i / w) === h - 1) classes.push('last-r');
        if (clue === CLUE_BLACK) classes.push('black', 'clue-black');
        if (clue === CLUE_WHITE) classes.push('clue-white');
        return el('div', { class: classes.join(' '), 'data-cell': i });
    });
    const cellsEl = el('div', { class: 'stp-cells', role: 'grid', 'aria-label': '盤面' }, cells);

    // 使う形の一覧
    const pieceNodes = new Map();
    const piecesEl = el('div', { class: 'stp-pieces', 'aria-label': `使う形：${pieces.map(id => PIECE_NAMES[id]).join('、')}` });
    for (const id of pieces) {
        const shape = DISPLAY[id];
        const pw = Math.max(...shape.map(c => c[0])) + 1;
        const ph = Math.max(...shape.map(c => c[1])) + 1;
        const node = svg('svg', { class: 'stp-piece', viewBox: `0 0 ${pw * MINI} ${ph * MINI}`, width: pw * MINI, height: ph * MINI, 'data-piece': id, role: 'img', 'aria-label': PIECE_NAMES[id] });
        shape.forEach(([x, y]) => node.append(svg('rect', { x: x * MINI + 0.5, y: y * MINI + 0.5, width: MINI - 1, height: MINI - 1, rx: 1.5 })));
        pieceNodes.set(id, node);
        piecesEl.append(node);
    }

    const paintButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'true', 'data-tool': 'paint' }, [el('span', { class: 'tool-icon tool-paint' }), '塗る']);
    const dotButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'dot' }, [el('span', { class: 'tool-icon tool-dot' }), '・を付ける']);
    const tools = el('div', { class: 'stp-tools' }, [paintButton, dotButton]);
    const root = el('div', { class: 'stp' }, [cellsEl, piecesEl, tools]);
    root.style.setProperty('--w', w);
    root.style.setProperty('--h', h);
    container.replaceChildren(root);

    const setMode = (next) => {
        mode = next;
        paintButton.setAttribute('aria-pressed', String(mode === PAINT));
        dotButton.setAttribute('aria-pressed', String(mode === DOT));
    };
    paintButton.addEventListener('click', () => setMode(PAINT));
    dotButton.addEventListener('click', () => setMode(DOT));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const cell = Math.max(16, Math.floor(Math.min((width - 8) / w, (height - PIECES_HEIGHT - (readOnly ? 0 : TOOLS_HEIGHT) - 8) / h, 56)));
        root.style.setProperty('--cell', `${cell}px`);
    });

    // なぞりで実際に書くマス（別の印は書き換えない・消さない）
    const targets = () => {
        const from = state.cells[stroke.start];
        return stroke.cells.filter(cell => cell === stroke.start || state.cells[cell] === (stroke.value === EMPTY ? from : EMPTY));
    };

    const paint = () => {
        const shown = state.cells.slice();
        if (stroke) targets().forEach(cell => { shown[cell] = stroke.value; });
        // 理由になるマス（{ why }）は、破線で区別する
        const highlight = new Set(decoration.highlight ?? []);
        const why = new Set((decoration.highlight ?? []).flatMap(x => (typeof x === 'number' ? [] : [x.why])));
        const errors = new Set(decoration.errors ?? []);
        const preview = new Set(stroke ? targets() : []);
        cells.forEach((node, i) => {
            const free = clues[i] === CLUE_NONE;
            node.classList.toggle('black', clues[i] === CLUE_BLACK || (free && shown[i] === PAINT));
            node.classList.toggle('dot', free && shown[i] === DOT);
            node.classList.toggle('error', errors.has(i));
            node.classList.toggle('preview', preview.has(i));
            node.classList.toggle('recommended', highlight.has(i));
            node.classList.toggle('why', why.has(i));
        });
        const formed = formedPieces(puzzle, shown);
        pieceNodes.forEach((node, id) => node.classList.toggle('done', formed.has(id)));
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    const cellFrom = (event, clamp) => {
        const rect = cellsEl.getBoundingClientRect();
        const x = clamp ? Math.min(rect.right - 1, Math.max(rect.left + 1, event.clientX)) : event.clientX;
        const y = clamp ? Math.min(rect.bottom - 1, Math.max(rect.top + 1, event.clientY)) : event.clientY;
        return cellAt(rect, w, h, x, y);
    };
    // 指の位置（マスの大きさを1、盤の左上を 0, 0。盤の外は、端のマスの中にする）
    const positionOf = (event) => {
        const rect = cellsEl.getBoundingClientRect();
        const inside = (value, n) => Math.min(n - 0.01, Math.max(0.01, value));
        return [inside((event.clientX - rect.left) / rect.width * w, w), inside((event.clientY - rect.top) / rect.height * h, h)];
    };
    const onDown = (event) => {
        if (readOnly || decoration.solved || event.button > 0 || stroke) return;
        const cell = cellFrom(event, false);
        if (cell < 0) return;
        event.preventDefault();
        cellsEl.setPointerCapture?.(event.pointerId);
        const free = clues[cell] === CLUE_NONE;
        stroke = { pointer: event.pointerId, start: free ? cell : -1, cells: free ? [cell] : [], value: free && state.cells[cell] === mode ? EMPTY : mode, dragging: false, at: positionOf(event) };
        paint();
    };
    const onMove = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても抜けないように、前の位置からの間で通ったマスを順にたどる（まとめて届く途中の位置も使う）
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const at = positionOf(point);
            // 動きが小さいうちは、隣のマスに入っても、始めのマスを押したままとする
            if (!stroke.dragging && Math.hypot(at[0] - stroke.at[0], at[1] - stroke.at[1]) < DRAG_REACH) continue;
            stroke.dragging = true;
            for (const [x, y] of cellsBetween(...stroke.at, ...at)) {
                const cell = y * w + x;
                if (clues[cell] !== CLUE_NONE || stroke.cells.includes(cell)) continue;
                stroke.cells.push(cell);
                changed = true;
            }
            stroke.at = at;
        }
        if (changed) paint();
    };
    const onUp = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const strokeList = targets();
        const { value } = stroke;
        stroke = null;
        paint();
        if (strokeList.length) onInput({ cells: strokeList, value });
    };
    cellsEl.addEventListener('pointerdown', onDown);
    cellsEl.addEventListener('pointermove', onMove);
    cellsEl.addEventListener('pointerup', onUp);
    // ブラウザに取り消されたなぞりは、何も入れずに捨てる
    cellsEl.addEventListener('pointercancel', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        stroke = null;
        paint();
    });
    if (readOnly) tools.hidden = true;

    paint();
    return {
        update(next, options = {}) {
            const prev = state;
            state = next;
            decoration = options;
            paint();
            // 新しく塗ったマスは軽くはねて現れ、「・」はふわっと出る（なぞったときは少しずつずらす）
            let order = 0;
            next.cells.forEach((value, i) => {
                if (clues[i] !== CLUE_NONE || value === prev.cells[i] || value === EMPTY) return;
                const delay = Math.min(order++ * 15, 150);
                if (value === PAINT) Motion.popIn(cells[i], { duration: 220, delay });
                else if (value === DOT) Motion.fadeIn(cells[i], { duration: 180, delay });
            });
            // 解けた瞬間だけ、盤を軽く目立たせる
            const solvedNow = Boolean(options.solved);
            if (solvedNow && !wasSolved) Motion.pulse(cellsEl, { duration: 400, scale: 1.02 });
            wasSolved = solvedNow;
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
