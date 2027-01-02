// games/tents からコピーしたファイル。ここでは直さず、games/tents で直してから同期する
/**
 * テントの画面
 * マスを押して離すと、テント → 芝生 → 空 の順に変える。押したまま別のマスへなぞると、なぞったマスに芝生を付ける
 * （始めのマスが芝生なら、なぞったマスの芝生を消す。テントと木のマスはそのまま）。指を離したときに1つの入力として送る
 * 盤面の上に列ごと、左に行ごとのテントの数を出す
 */

import { injectStyle, el, svg, observeSize, cellAt, cellsBetween } from '../common/dom.js';
import { shapeOf, unpaired, EMPTY, TENT, GRASS } from './logic.js';
import * as Motion from '../../motion/motion.js';

const UNPAIRED_TEXT = '点線の所で、木とテントを1つずつ組にできません';
const NOTE_HEIGHT = 22; // 理由の1行。盤の大きさが変わらないように、いつも空けておく

const CSS = `
.tents { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; --grass: color-mix(in srgb, #7cb35a 28%, var(--cell-bg)); --leaf: #3f8a4a; --trunk: #8a5a32; --canvas: #d9822b; }
.tents .note { flex: none; margin: 0; height: 22px; line-height: 22px; font-size: 13px; color: var(--error); white-space: nowrap; }
.tents .mark.unpaired { stroke: var(--error); stroke-width: 2.5; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
.tents svg { display: block; touch-action: none; cursor: pointer; }
.tents .bg { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 2; }
.tents .grid { stroke: var(--line); stroke-width: 1; }
.tents .cell { fill: transparent; }
.tents .cell.grass { fill: var(--grass); }
.tents .cell.preview { stroke: var(--accent); stroke-width: 2; }
.tents .band { fill: var(--clue-band); }
.tents .clue { fill: var(--ink); font-weight: 800; text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.tents .clue.done { fill: var(--ink-faint); }
.tents .clue.error { fill: var(--error); }
.tents .leaf { fill: var(--leaf); }
.tents .trunk { fill: var(--trunk); }
.tents .tent { fill: var(--canvas); stroke: var(--ink); stroke-width: 1.5; stroke-linejoin: round; }
.tents .piece { transform-box: fill-box; transform-origin: center; }
.tents .tent.error { fill: var(--error); }
.tents .door { fill: var(--ink); opacity: .55; }
.tents .tuft { stroke: var(--leaf); stroke-width: 1.5; stroke-linecap: round; fill: none; opacity: .7; }
.tents .mark { fill: transparent; pointer-events: none; }
.tents .mark.basis { stroke: var(--hint); stroke-width: 2; stroke-dasharray: 4 3; vector-effect: non-scaling-stroke; }
.tents .mark.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.tents.solved .bg { stroke: var(--accent-strong); }
`;

const NEXT = { [EMPTY]: TENT, [TENT]: GRASS, [GRASS]: EMPTY };

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('tents', CSS);
    const { width: w, height: h } = puzzle;
    const { isTree, ring, lines } = shapeOf(puzzle);
    let state = initial;
    let decoration = {};
    let stroke = null; // 押している途中 { start, cells, value, moved }

    // 座標は、左と上に数字の欄（1マス分）をとる
    const root = el('div', { class: 'tents' });
    const board = svg('svg', { viewBox: `0 0 ${w + 1} ${h + 1}`, role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'note', 'aria-live': 'polite' });
    root.append(board);
    if (!readOnly) root.append(note);
    container.replaceChildren(root);

    const xOf = (cell) => (cell % w) + 1;
    const yOf = (cell) => Math.floor(cell / w) + 1;
    board.append(svg('rect', { class: 'band', x: 1, y: 0, width: w, height: 1 }), svg('rect', { class: 'band', x: 0, y: 1, width: 1, height: h }));
    board.append(svg('rect', { class: 'bg', x: 1, y: 1, width: w, height: h, 'vector-effect': 'non-scaling-stroke' }));
    const cellRects = Array.from({ length: w * h }, (_, i) => {
        const rect = svg('rect', { class: 'cell', x: xOf(i), y: yOf(i), width: 1, height: 1 });
        board.append(rect);
        return rect;
    });
    for (let c = 1; c < w; c++) board.append(svg('line', { class: 'grid', x1: c + 1, y1: 1, x2: c + 1, y2: h + 1, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 1; r < h; r++) board.append(svg('line', { class: 'grid', x1: 1, y1: r + 1, x2: w + 1, y2: r + 1, 'vector-effect': 'non-scaling-stroke' }));
    const clues = lines.map(line => {
        const text = line.kind === 'row'
            ? svg('text', { class: 'clue', x: 0.5, y: line.index + 1.53, 'font-size': 0.55 })
            : svg('text', { class: 'clue', x: line.index + 1.5, y: 0.53, 'font-size': 0.55 });
        text.textContent = String(line.need);
        board.append(text);
        return text;
    });
    // 木（動かない）
    puzzle.trees.forEach(cell => {
        const x = xOf(cell) + 0.5;
        const y = yOf(cell) + 0.5;
        board.append(svg('rect', { class: 'trunk', x: x - 0.06, y: y + 0.08, width: 0.12, height: 0.3 }));
        board.append(svg('circle', { class: 'leaf', cx: x, cy: y - 0.1, r: 0.27 }));
        board.append(svg('circle', { class: 'leaf', cx: x - 0.17, cy: y + 0.06, r: 0.16 }));
        board.append(svg('circle', { class: 'leaf', cx: x + 0.17, cy: y + 0.06, r: 0.16 }));
    });
    const pieceLayer = svg('g');
    const markLayer = svg('g');
    const marks = cellRects.map((_, i) => {
        const mark = svg('rect', { class: 'mark', x: xOf(i) + 0.06, y: yOf(i) + 0.06, width: 0.88, height: 0.88, rx: 0.12, 'vector-effect': 'non-scaling-stroke' });
        markLayer.append(mark);
        return mark;
    });
    board.append(pieceLayer, markLayer);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const room = height - (readOnly ? 0 : NOTE_HEIGHT);
        const unit = Math.floor(Math.min(width / (w + 1), room / (h + 1), 52));
        board.setAttribute('width', unit * (w + 1));
        board.setAttribute('height', unit * (h + 1));
    });

    const tent = (cell, error) => {
        const x = xOf(cell) + 0.5;
        const y = yOf(cell) + 0.5;
        const group = svg('g', { class: 'piece' });
        group.append(svg('path', { class: `tent${error ? ' error' : ''}`, d: `M${x} ${y - 0.32} L${x + 0.34} ${y + 0.28} L${x - 0.34} ${y + 0.28} Z`, 'vector-effect': 'non-scaling-stroke' }));
        group.append(svg('path', { class: 'door', d: `M${x} ${y - 0.02} L${x + 0.11} ${y + 0.28} L${x - 0.11} ${y + 0.28} Z` }));
        return group;
    };
    const tuft = (cell) => {
        const x = xOf(cell) + 0.5;
        const y = yOf(cell) + 0.62;
        return svg('path', { class: 'tuft', d: `M${x - 0.12} ${y} l-0.05 -0.14 M${x} ${y} l0 -0.18 M${x + 0.12} ${y} l0.05 -0.14`, 'vector-effect': 'non-scaling-stroke' });
    };

    let prevShown = null; // 前回描いた並び（新しく置かれたテントを見つけるため）
    const paint = () => {
        const shown = state.cells.slice();
        if (stroke?.moved) stroke.cells.forEach(cell => { if (shown[cell] !== TENT) shown[cell] = stroke.value; });
        const errors = decoration.errors ?? [];
        const errorCells = new Set(errors.filter(Number.isInteger));
        const errorLines = new Set(errors.filter(e => e && typeof e === 'object').map(e => `${e.kind}:${e.index}`));
        const preview = new Set(stroke?.moved ? stroke.cells : []);
        cellRects.forEach((rect, i) => {
            rect.classList.toggle('grass', shown[i] === GRASS);
            rect.classList.toggle('preview', preview.has(i));
        });
        lines.forEach((line, k) => {
            const count = line.cells.filter(cell => shown[cell] === TENT).length;
            clues[k].classList.toggle('done', count === line.need);
            clues[k].classList.toggle('error', errorLines.has(`${line.kind}:${line.index}`));
        });
        const pieces = shown.map((value, cell) => {
            if (isTree[cell]) return null;
            if (value === TENT) return { cell, node: tent(cell, errorCells.has(cell)) };
            return value === GRASS ? { cell, node: tuft(cell) } : null;
        }).filter(Boolean);
        pieceLayer.replaceChildren(...pieces.map(piece => piece.node));
        // 新しく置かれたテントは、はねて出す（最初の描画と、なぞりの途中では出さない）
        if (prevShown && !stroke) {
            pieces.forEach(({ cell, node }) => {
                if (shown[cell] === TENT && prevShown[cell] !== TENT) Motion.popIn(node);
            });
        }
        prevShown = shown.slice();
        // 数はそろって、となり合ってもいないのに組にできないときは、原因の所に印を付ける（付けないと、理由がわからない）
        const isTent = cell => shown[cell] === TENT;
        const counted = lines.every(line => line.cells.filter(isTent).length === line.need)
            && !shown.some((value, cell) => value === TENT && ring[cell].some(isTent));
        const stuck = counted ? unpaired(puzzle, isTent) : { trees: [], tents: [] };
        const stuckCells = new Set([...stuck.trees, ...stuck.tents]);
        note.textContent = stuckCells.size ? UNPAIRED_TEXT : '';
        const highlight = new Set(decoration.highlight ?? []);
        const basis = new Set((decoration.highlight ?? []).filter(x => x?.k === 'basis').map(x => x.i));
        marks.forEach((mark, i) => {
            mark.classList.toggle('unpaired', stuckCells.has(i));
            mark.classList.toggle('recommended', highlight.has(i));
            mark.classList.toggle('basis', basis.has(i));
        });
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    // 押した位置のマス（数字の欄と盤面の外は -1）
    const cellOf = (event) => {
        const rect = board.getBoundingClientRect();
        const unit = rect.width / (w + 1);
        const inner = { left: rect.left + unit, top: rect.top + rect.height / (h + 1), width: unit * w, height: (rect.height / (h + 1)) * h };
        return cellAt(inner, w, h, event.clientX, event.clientY);
    };

    // 指の位置（マスの大きさを1、数字の帯を除いた盤の左上を 0, 0）
    const positionOf = (event) => {
        const rect = board.getBoundingClientRect();
        return [(event.clientX - rect.left) / (rect.width / (w + 1)) - 1, (event.clientY - rect.top) / (rect.height / (h + 1)) - 1];
    };

    board.addEventListener('pointerdown', (event) => {
        // なぞっている間の2本目の指は数えない
        if (readOnly || decoration.solved || event.button > 0 || stroke) return;
        const cell = cellOf(event);
        if (cell < 0 || isTree[cell]) return;
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        stroke = { id: event.pointerId, start: cell, cells: [cell], value: state.cells[cell] === GRASS ? EMPTY : GRASS, moved: false, at: positionOf(event) };
    });
    board.addEventListener('pointermove', (event) => {
        if (stroke?.id !== event.pointerId) return;
        // 速くなぞっても抜けないように、前の位置からの間で通ったマスを順にたどる（まとめて届く途中の位置も使う）
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const at = positionOf(point);
            for (const [x, y] of cellsBetween(...stroke.at, ...at)) {
                if (x < 0 || y < 0 || x >= w || y >= h) continue;
                const cell = y * w + x;
                if (isTree[cell] || stroke.cells.includes(cell)) continue;
                stroke.moved = true;
                stroke.cells.push(cell);
                changed = true;
            }
            stroke.at = at;
        }
        if (changed) paint();
    });
    const finish = (event) => {
        if (stroke?.id !== event.pointerId) return;
        const { start, moved, value } = stroke;
        // なぞったときは、テントのマスは変えない
        const cells = moved ? stroke.cells.filter(cell => state.cells[cell] !== TENT) : [start];
        stroke = null;
        paint();
        if (!moved) onInput({ cells, value: NEXT[state.cells[start]] });
        else if (cells.length) onInput({ cells, value });
    };
    board.addEventListener('pointerup', finish);
    for (const type of ['pointercancel', 'lostpointercapture']) {
        board.addEventListener(type, (event) => {
            if (stroke?.id !== event.pointerId) return;
            stroke = null;
            paint();
        });
    }

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
