/**
 * ダブルチョコの画面
 * 白と灰色のマスに数字を重ねて描く。マスの間の線に沿って、点から点へなぞると、通った辺に線を引く（最初の辺にすでに線があれば、なぞった辺の線を消す）
 * 線を押すと、その線を引く・消す。指を離したときに1つの入力として送る
 * ヒントの光らせるもの（highlight）は、マスの番号と、理由のマスの { k: 'basis', i: マス }
 * 盤の下に、赤い所・点線の所の理由を一言出す（中身は logic.js の inspect）
 */

import { injectStyle, el, svg, observeSize, cellsBetween } from '../common/dom.js';
import { edgeBetween, edgeEnds, inspect, horizontalCount, RULE } from './logic.js';
import * as Motion from '../../motion/motion.js';

const NOTE_HEIGHT = 22; // 理由の1行。盤の大きさが変わらないように、いつも空けておく

const CSS = `
.double-choco { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; }
.double-choco svg { display: block; touch-action: none; cursor: pointer; }
.double-choco .note { flex: none; margin: 0; height: 22px; line-height: 22px; font-size: 13px; color: var(--ink-soft); white-space: nowrap; }
.double-choco .note.error { color: var(--error); }
.double-choco .cell { fill: #ffffff; }
.double-choco .cell.gray { fill: #b6bac4; }
.double-choco .done { fill: var(--accent); fill-opacity: .2; }
.double-choco .cell-mark { fill: transparent; }
.double-choco .cell-mark.error { fill: var(--error); fill-opacity: .3; }
.double-choco .cell-mark.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: .07; }
.double-choco .spot { fill: none; stroke: none; stroke-width: 2; stroke-dasharray: 4 3; pointer-events: none; }
.double-choco .spot.watch { stroke: var(--ink-soft); }
.double-choco .spot.basis { stroke: var(--hint); stroke-width: 2.5; }
.double-choco .grid { stroke: var(--ink-faint); stroke-width: 1; stroke-dasharray: 2 3; }
.double-choco .dot { fill: var(--ink-faint); }
.double-choco .edge { stroke: var(--ink); stroke-linecap: round; }
.double-choco .edge.preview { stroke: var(--accent); }
.double-choco .edge.extra { stroke: var(--error); }
.double-choco .edge.erasing { stroke: var(--error); stroke-dasharray: .12 .16; }
.double-choco .edge.enter { animation: double-choco-edge-in calc(.18s * var(--motion-scale, 1)) ease-out; }
@keyframes double-choco-edge-in { from { opacity: 0; } }
.double-choco .num { fill: var(--ink); font-weight: 800; text-anchor: middle; dominant-baseline: central; pointer-events: none; font-family: inherit; }
.double-choco .frame { fill: none; stroke: var(--ink); stroke-width: 2.5; }
.double-choco.solved .frame { stroke: var(--accent-strong); stroke-width: 3; }
.double-choco.solved .edge { stroke: var(--accent-strong); }
`;

const MARGIN = 0.4; // 盤面のまわりの余白（マスの大きさを1として）
const EDGE_REACH = 0.35; // 押した位置が、辺からこれより近ければ、その辺を押したことにする（マスの大きさを1として）
const VERTEX_REACH = 0.38;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('double-choco', CSS);
    const { width: w, height: h, colors, clues } = puzzle;
    const nh = horizontalCount(puzzle);
    let state = initial;
    let decoration = {};
    let stroke = null; // なぞっている途中 { x, y, vertices, edges, value, dragging }

    const vb = [-MARGIN, -MARGIN, w + MARGIN * 2, h + MARGIN * 2];
    const root = document.createElement('div');
    root.className = 'double-choco';
    const board = svg('svg', { viewBox: vb.join(' '), role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'note', 'aria-live': 'polite' });
    root.append(board);
    if (!readOnly) root.append(note);
    container.replaceChildren(root);

    colors.forEach((color, i) => board.append(svg('rect', { class: `cell${color ? ' gray' : ''}`, x: i % w, y: Math.floor(i / w), width: 1, height: 1 })));
    const doneLayer = svg('g');
    board.append(doneLayer);
    const marks = Array.from({ length: w * h }, (_, i) => {
        const mark = svg('rect', { class: 'cell-mark', x: i % w, y: Math.floor(i / w), width: 1, height: 1 });
        board.append(mark);
        return mark;
    });
    // 理由のマス・見直す所の点線（線や数字に重ならないよう、内側に描く）
    const spots = Array.from({ length: w * h }, (_, i) => {
        const spot = svg('rect', { class: 'spot', x: (i % w) + 0.1, y: Math.floor(i / w) + 0.1, width: 0.8, height: 0.8, rx: 0.1, 'vector-effect': 'non-scaling-stroke' });
        board.append(spot);
        return spot;
    });
    for (let c = 1; c < w; c++) board.append(svg('line', { class: 'grid', x1: c, y1: 0, x2: c, y2: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 1; r < h; r++) board.append(svg('line', { class: 'grid', x1: 0, y1: r, x2: w, y2: r, 'vector-effect': 'non-scaling-stroke' }));
    for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) board.append(svg('circle', { class: 'dot', cx: x, cy: y, r: 0.05 }));
    clues.forEach(([cell, n]) => {
        const text = svg('text', { class: 'num', x: (cell % w) + 0.5, y: Math.floor(cell / w) + 0.54, 'font-size': 0.62 });
        text.textContent = String(n);
        board.append(text);
    });
    const edgeLayer = svg('g');
    board.append(edgeLayer);
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: w, height: h, 'vector-effect': 'non-scaling-stroke' }));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const cell = Math.floor(Math.min(width / vb[2], (height - (readOnly ? 0 : NOTE_HEIGHT)) / vb[3], 60));
        board.setAttribute('width', cell * vb[2]);
        board.setAttribute('height', cell * vb[3]);
    });

    let found = inspect(puzzle, state.edges); // 今の盤面を調べた結果（状態が変わったときだけ調べ直す）
    let prevEdges = null; // 前に描いた線（新しく引いた線だけを軽く現れさせる）
    const paint = () => {
        const errors = new Set((decoration.errors ?? []).filter(Number.isInteger));
        const extras = new Set((decoration.errors ?? []).filter(x => Number.isInteger(x?.edge)).map(x => x.edge));
        const lit = new Set(decoration.highlight ?? []);
        const basis = new Set((decoration.highlight ?? []).filter(x => x?.k === 'basis').map(x => x.i));
        const watch = new Set(readOnly || decoration.solved ? [] : found.watch);
        // 今のなぞりを重ねた線
        const shown = new Set(state.edges);
        const preview = new Set();
        const erasing = new Set();
        if (stroke?.edges.length) {
            stroke.edges.forEach(edge => {
                if (stroke.value === 1) { shown.add(edge); preview.add(edge); } else erasing.add(edge);
            });
        }
        // できあがったブロックは、うすく塗る（1つのブロックは1つの組。新しくできたものが分かるよう、最初のマスの番号を覚える）
        doneLayer.replaceChildren(...found.regions.filter(region => region.ok).map(region => {
            const group = svg('g', { 'data-first': Math.min(...region.cells) });
            region.cells.forEach(cell => group.append(svg('rect', { class: 'done', x: cell % w, y: Math.floor(cell / w), width: 1, height: 1 })));
            return group;
        }));
        const lines = [];
        const all = new Set([...shown, ...erasing]);
        for (const edge of [...all].sort((a, b) => a - b)) {
            const [x1, y1, x2, y2] = edgeEnds(puzzle, edge);
            const extra = erasing.has(edge) ? ' erasing' : preview.has(edge) ? ' preview' : extras.has(edge) ? ' extra' : prevEdges && !prevEdges.has(edge) ? ' enter' : '';
            lines.push(svg('line', { class: `edge${extra}`, x1, y1, x2, y2, 'stroke-width': 0.11 }));
        }
        edgeLayer.replaceChildren(...lines);
        prevEdges = new Set(state.edges);
        marks.forEach((mark, i) => {
            mark.classList.toggle('error', errors.has(i));
            mark.classList.toggle('recommended', lit.has(i));
            spots[i].classList.toggle('watch', watch.has(i) && !basis.has(i));
            spots[i].classList.toggle('basis', basis.has(i));
        });
        const wrong = errors.size > 0 || extras.size > 0;
        note.textContent = wrong ? found.reason : watch.size ? found.soft : '';
        note.classList.toggle('error', wrong);
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    // 画面の位置を、盤面の座標（マスの大きさを1として、左上の点が 0, 0）にする
    const toBoard = (event) => {
        const rect = board.getBoundingClientRect();
        return [(event.clientX - rect.left) / rect.width * vb[2] + vb[0], (event.clientY - rect.top) / rect.height * vb[3] + vb[1]];
    };
    // 点を中心にした1マス四方を1つのマスとみなした座標（cellsBetween に渡す）
    const aroundVertex = ([x, y]) => [Math.min(w + 1 - 1e-6, Math.max(0, x + 0.5)), Math.min(h + 1 - 1e-6, Math.max(0, y + 0.5))];
    const vertexAt = (x, y) => {
        const c = Math.min(w, Math.max(0, Math.round(x)));
        const r = Math.min(h, Math.max(0, Math.round(y)));
        return { x: c, y: r, d: Math.hypot(x - c, y - r) };
    };
    // いちばん近い辺（盤面のふちは除く）
    const edgeAt = (x, y) => {
        const options = [];
        const hr = Math.round(y);
        if (hr >= 1 && hr <= h - 1 && x >= 0 && x < w) options.push([Math.abs(y - hr), (hr - 1) * w + Math.floor(x)]);
        const vc = Math.round(x);
        if (vc >= 1 && vc <= w - 1 && y >= 0 && y < h) options.push([Math.abs(x - vc), nh + Math.floor(y) * (w - 1) + vc - 1]);
        options.sort((a, b) => a[0] - b[0]);
        return options.length && options[0][0] < EDGE_REACH ? options[0][1] : -1;
    };

    // なぞり：今いる点が、最後の点と同じ行・列なら、間の辺をまとめて足す。1つ前の点に戻ったら、最後の辺を外す
    const extend = (to) => {
        const path = stroke.vertices;
        const last = path[path.length - 1];
        if (to.x === last.x && to.y === last.y) return false;
        if (path.length >= 2 && to.x === path[path.length - 2].x && to.y === path[path.length - 2].y) {
            path.pop();
            stroke.edges.pop();
            return true;
        }
        if (last.x !== to.x && last.y !== to.y) return false;
        const dx = Math.sign(to.x - last.x);
        const dy = Math.sign(to.y - last.y);
        let changed = false;
        for (let at = last; at.x !== to.x || at.y !== to.y;) {
            const next = { x: at.x + dx, y: at.y + dy };
            const edge = edgeBetween(puzzle, at.x, at.y, next.x, next.y);
            if (edge < 0 || stroke.edges.includes(edge)) break;
            if (!stroke.edges.length) stroke.value = state.edges.includes(edge) ? 0 : 1;
            stroke.edges.push(edge);
            path.push(next);
            at = next;
            changed = true;
        }
        return changed;
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || stroke) return;
        const [x, y] = toBoard(event);
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        const { x: vx, y: vy } = vertexAt(x, y);
        stroke = { pointer: event.pointerId, x, y, vertices: [{ x: vx, y: vy }], edges: [], value: 1, dragging: false, at: [x, y], passed: [] };
    });
    board.addEventListener('pointermove', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても角が抜けないように、まとめて届く途中の位置も使う。指が通った点の範囲（点を中心にした1マス四方）を順にためておき、
        // 点の近くに来たら、ためた順につなぐ
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const [x, y] = toBoard(point);
            if (!stroke.dragging && Math.hypot(x - stroke.x, y - stroke.y) < 0.4) continue;
            stroke.dragging = true;
            for (const [c, r] of cellsBetween(...aroundVertex(stroke.at), ...aroundVertex([x, y]))) stroke.passed.push({ x: c, y: r });
            stroke.at = [x, y];
            if (vertexAt(x, y).d >= VERTEX_REACH) continue;
            for (const vertex of stroke.passed) {
                if (extend(vertex)) changed = true;
            }
            stroke.passed = [];
        }
        if (changed) paint();
    });
    const finish = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const { edges, value, dragging, x, y } = stroke;
        stroke = null;
        if (edges.length) {
            paint();
            onInput({ edges: edges.slice(), value, rule: RULE });
            return;
        }
        if (!dragging) {
            const edge = edgeAt(x, y);
            if (edge >= 0) onInput({ edges: [edge], value: state.edges.includes(edge) ? 0 : 1, rule: RULE });
        }
        paint();
    };
    board.addEventListener('pointerup', finish);
    // ブラウザに取り消されたなぞりは、何も入れずに捨てる
    board.addEventListener('pointercancel', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        stroke = null;
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            // 新しくできたブロックは、軽くはねて現れる
            const before = new Set(found.regions.filter(region => region.ok).map(region => Math.min(...region.cells)));
            if (next !== state) found = inspect(puzzle, next.edges);
            state = next;
            decoration = options;
            paint();
            if (!options.solved) {
                [...doneLayer.children].forEach(node => {
                    if (before.has(Number(node.getAttribute('data-first')))) return;
                    node.style.transformBox = 'fill-box';
                    node.style.transformOrigin = 'center';
                    Motion.popIn(node, { duration: 220 });
                });
            }
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
