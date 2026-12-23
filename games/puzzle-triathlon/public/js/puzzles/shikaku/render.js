// games/shikaku からコピーしたファイル。ここでは直さず、games/shikaku で直してから同期する
/**
 * 四角に切れの画面
 * マスからマスへなぞると、その2マスを角にした長方形を描く（なぞっている間は、下書きの枠を見せる）
 * 長方形を押して離すと消す。何もない 1 の数字のマスを押して離すと、1マスの長方形を描く。なぞって始めのマスに戻すと取りやめ
 * なぞっている間は、大きさ（たて×よこ=マス数）と、置くと消える長方形を見せる。条件の合った長方形の数字は薄くする
 */

import { injectStyle, svg, observeSize, cellAt } from '../common/dom.js';
import { containsCell, sameRect, overlaps } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.shikaku { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
.shikaku svg { display: block; touch-action: none; cursor: pointer; }
.shikaku .bg { fill: var(--cell-bg); }
.shikaku .grid { stroke: var(--line); stroke-width: 1; }
.shikaku .frame { fill: none; stroke: var(--ink); stroke-width: 2; }
.shikaku .cell-mark { fill: transparent; }
.shikaku .cell-mark.recommended { fill: var(--hint-fill); }
.shikaku .cell-mark.why { opacity: .55; }
.shikaku .area { stroke: var(--ink); stroke-width: 2.5; stroke-linejoin: round; }
.shikaku .area.error { stroke: var(--error); stroke-dasharray: 6 4; }
.shikaku .area.preview { fill: var(--accent); fill-opacity: .18; stroke: var(--accent); stroke-dasharray: 4 3; }
.shikaku .area.gone { stroke: var(--error); stroke-dasharray: 2 4; opacity: .65; }
.shikaku .area-fill.gone { fill-opacity: .06; }
.shikaku .size { fill: var(--accent-strong); stroke: var(--cell-bg); stroke-width: .12; paint-order: stroke; font-weight: 800; text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.shikaku .size.match { fill: var(--ink); }
.shikaku .clue.done { fill: var(--ink-faint); }
.shikaku .hint-frame { fill: none; stroke: var(--hint); stroke-width: 3; stroke-dasharray: 3 4; }
.shikaku .clue { fill: var(--ink); font-weight: 800; text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.shikaku.solved .frame { stroke: var(--accent-strong); stroke-width: 3; }
`;

// 長方形の色（うすく塗るので、明るい画面でも暗い画面でも読める）
const COLORS = ['#e07a5f', '#3d85c6', '#6aa84f', '#e6a23c', '#8e6cc4', '#2aa198', '#d35d8f', '#9a9a2e'];

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('shikaku', CSS);
    const { width: w, height: h, clues } = puzzle;
    let state = initial;
    let decoration = {};
    let drag = null; // { pointer, from, to, moved }（moved は始めのマスから一度でも出たか）

    const root = document.createElement('div');
    root.className = 'shikaku';
    const board = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    container.replaceChildren(root);

    board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: w, height: h }));
    const marks = Array.from({ length: w * h }, (_, i) => {
        const mark = svg('rect', { class: 'cell-mark', x: i % w, y: Math.floor(i / w), width: 1, height: 1 });
        board.append(mark);
        return mark;
    });
    const areaLayer = svg('g');
    board.append(areaLayer);
    for (let c = 1; c < w; c++) board.append(svg('line', { class: 'grid', x1: c, y1: 0, x2: c, y2: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 1; r < h; r++) board.append(svg('line', { class: 'grid', x1: 0, y1: r, x2: w, y2: r, 'vector-effect': 'non-scaling-stroke' }));
    const outlineLayer = svg('g');
    board.append(outlineLayer);
    const clueNodes = clues.map(([cell, n]) => {
        const label = svg('text', { class: 'clue', x: (cell % w) + 0.5, y: Math.floor(cell / w) + 0.5, 'font-size': n >= 10 ? 0.5 : 0.6 });
        label.textContent = String(n);
        board.append(label);
        return label;
    });
    const topLayer = svg('g');
    board.append(topLayer);
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: w, height: h, 'vector-effect': 'non-scaling-stroke' }));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const cell = Math.floor(Math.min(width / w, height / h, 60));
        board.setAttribute('width', cell * w);
        board.setAttribute('height', cell * h);
    });

    const box = ([top, left, bottom, right], inset = 0.04) => ({
        x: left + inset, y: top + inset, width: right - left + 1 - inset * 2, height: bottom - top + 1 - inset * 2
    });
    const rectOf = (a, b) => {
        const [ra, ca, rb, cb] = [Math.floor(a / w), a % w, Math.floor(b / w), b % w];
        return [Math.min(ra, rb), Math.min(ca, cb), Math.max(ra, rb), Math.max(ca, cb)];
    };
    // 長方形の色は、中の数字のマスで決める（描き直しても同じ色）
    const colorOf = (rect) => {
        const clue = clues.findIndex(([cell]) => containsCell(rect, w, cell));
        return COLORS[(clue < 0 ? rect[0] * 7 + rect[1] : clue) % COLORS.length];
    };

    let areaFills = [];     // 長方形の塗り（state.rects と同じ並び。置いた長方形を動かすために持つ）
    let areaOutlines = [];  // 長方形の輪郭（同上）
    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        areaFills = state.rects.map(rect => svg('rect', { ...box(rect, 0), class: 'area-fill', fill: colorOf(rect), 'fill-opacity': 0.22 }));
        areaLayer.replaceChildren(...areaFills);
        areaOutlines = state.rects.map((rect, i) => svg('rect', {
            ...box(rect), class: `area${errors.has(i) ? ' error' : ''}`, fill: 'none', rx: 0.08, 'vector-effect': 'non-scaling-stroke'
        }));
        outlineLayer.replaceChildren(...areaOutlines);
        const top = [];
        // 理由になるマス（{ why }）は色だけ付けて、枠は置く（消す）長方形にだけ付ける
        const highlight = (decoration.highlight ?? []).filter(x => typeof x === 'number');
        const why = new Set((decoration.highlight ?? []).flatMap(x => (typeof x === 'number' ? [] : [x.why])));
        if (highlight.length) {
            const rows = highlight.map(x => Math.floor(x / w));
            const cols = highlight.map(x => x % w);
            top.push(svg('rect', { ...box([Math.min(...rows), Math.min(...cols), Math.max(...rows), Math.max(...cols)], 0.1), class: 'hint-frame', rx: 0.1, 'vector-effect': 'non-scaling-stroke' }));
        }
        // 条件の合った長方形（まちがいでない長方形）の数字は薄くする
        clueNodes.forEach((node, k) => {
            const done = Boolean(decoration.errors) && state.rects.some((rect, i) => !errors.has(i) && containsCell(rect, w, clues[k][0]));
            node.classList.toggle('done', done);
        });
        if (drag && drag.to !== drag.from) {
            const rect = rectOf(drag.from, drag.to);
            top.push(svg('rect', { ...box(rect), class: 'area preview', rx: 0.08, 'vector-effect': 'non-scaling-stroke' }));
            // 置くと消える長方形（重なるもの。同じ長方形は何も変わらない）
            state.rects.forEach((other, i) => {
                if (sameRect(other, rect) || !overlaps(other, rect)) return;
                areaFills[i].classList.add('gone');
                areaOutlines[i].classList.add('gone');
            });
            // 大きさは、枠の上（盤の端なら下）に出す
            const [t, left, bottom, right] = rect;
            const [rows, cols] = [bottom - t + 1, right - left + 1];
            const inside = clues.filter(([cell]) => containsCell(rect, w, cell));
            const match = inside.length === 1 && inside[0][1] === rows * cols;
            const y = t > 0 ? t - 0.3 : bottom < h - 1 ? bottom + 1.3 : t + 0.3;
            const label = svg('text', { class: `size${match ? ' match' : ''}`, x: Math.min(w - 1.1, Math.max(1.1, left + cols / 2)), y, 'font-size': 0.45 });
            label.textContent = `${rows}×${cols}=${rows * cols}`;
            top.push(label);
        }
        topLayer.replaceChildren(...top);
        const lit = new Set(highlight);
        marks.forEach((mark, i) => {
            mark.classList.toggle('recommended', lit.has(i) || why.has(i));
            mark.classList.toggle('why', why.has(i));
        });
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || drag) return;
        const cell = cellAt(board.getBoundingClientRect(), w, h, event.clientX, event.clientY);
        if (cell < 0) return;
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        drag = { pointer: event.pointerId, from: cell, to: cell, moved: false };
    });
    board.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        const rect = board.getBoundingClientRect();
        // 盤面の外へ出たら、いちばん近い端のマスにする
        const x = Math.min(Math.max(event.clientX, rect.left + 1), rect.right - 1);
        const y = Math.min(Math.max(event.clientY, rect.top + 1), rect.bottom - 1);
        const cell = cellAt(rect, w, h, x, y);
        if (cell < 0 || cell === drag.to) return;
        drag.to = cell;
        drag.moved = true;
        paint();
    });
    const finish = (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        const { from, to, moved } = drag;
        drag = null;
        const tapped = from === to;
        // 始めのマスに戻して離すと取りやめ。空きマスを押しただけのときは、1 の数字のマスだけに置く
        if (tapped && moved) return paint();
        if (tapped && state.rects.some(rect => containsCell(rect, w, from))) onInput({ type: 'erase', cell: from });
        else if (!tapped || clues.some(([cell, n]) => cell === from && n === 1)) {
            const [top, left, bottom, right] = rectOf(from, to);
            onInput({ type: 'rect', top, left, bottom, right });
        }
        paint();
    };
    board.addEventListener('pointerup', finish);
    // ブラウザに取り消されたなぞりは、何も入れずに捨てる
    board.addEventListener('pointercancel', (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        drag = null;
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            // 置いたばかりの長方形（前の状態になかったもの）
            const added = next.rects.flatMap((rect, i) => (state.rects.some(other => sameRect(other, rect)) ? [] : [i]));
            state = next;
            decoration = options;
            paint();
            // 置いた長方形は、軽くはねて現れる
            for (const i of added) {
                for (const node of [areaFills[i], areaOutlines[i]]) {
                    if (!node) continue;
                    node.style.transformBox = 'fill-box';
                    node.style.transformOrigin = 'center';
                    Motion.popIn(node, { duration: 220 });
                }
            }
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
