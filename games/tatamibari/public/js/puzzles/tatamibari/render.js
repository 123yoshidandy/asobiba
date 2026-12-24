/**
 * タタミバリの画面
 * マスの間の線に沿って、点から点へなぞると、通った辺に線を引く（最初の辺にすでに線があれば、なぞった辺の線を消す）
 * 線を押すと、その線を引く・消す。指を離したときに1つの入力として送る
 * ヒントの光らせるもの（highlight）はマスの番号と、理由になるマス { why: 番号 }（点線の丸を付ける。長方形の中のマスもある）
 */

import { injectStyle, svg, observeSize, cellsBetween } from '../common/dom.js';
import { edgeBetween, edgeEnds, regionsOf, regionOk, horizontalCount, SQUARE, TALL } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.tatamibari { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
.tatamibari svg { display: block; touch-action: none; cursor: pointer; }
.tatamibari .bg { fill: var(--cell-bg); }
.tatamibari .tatami { fill: var(--accent); fill-opacity: .16; }
.tatamibari .tatami.tall { fill: #3d85c6; fill-opacity: .15; }
.tatamibari .tatami.wide { fill: #e6a23c; fill-opacity: .2; }
.tatamibari .cell-mark { fill: transparent; }
.tatamibari .cell-mark.error { fill: var(--error); fill-opacity: .25; }
.tatamibari .cell-mark.recommended { fill: var(--hint-fill); }
.tatamibari .cell-mark.why { opacity: .55; }
.tatamibari .grid { stroke: var(--line); stroke-width: 1; stroke-dasharray: 2 3; }
.tatamibari .dot { fill: var(--ink-faint); }
.tatamibari .edge { stroke: var(--ink); stroke-linecap: round; }
.tatamibari .edge.preview { stroke: var(--accent); }
.tatamibari .edge.erasing { stroke: var(--error); stroke-dasharray: .12 .16; }
.tatamibari .edge.enter { animation: tatami-edge-in calc(.18s * var(--motion-scale, 1)) ease-out; }
@keyframes tatami-edge-in { from { opacity: 0; } }
.tatamibari .symbol { fill: var(--ink); pointer-events: none; }
.tatamibari .hint-frame { fill: none; stroke: var(--hint); stroke-width: 3; stroke-dasharray: 3 4; }
.tatamibari .hint-why { fill: none; stroke: var(--hint); stroke-width: .07; stroke-dasharray: .02 .13; stroke-linecap: round; }
.tatamibari .frame { fill: none; stroke: var(--ink); stroke-width: 2.5; }
.tatamibari.solved .frame { stroke: var(--accent-strong); stroke-width: 3; }
.tatamibari.solved .edge { stroke: var(--accent-strong); }
`;

const MARGIN = 0.4; // 盤面のまわりの余白（マスの大きさを1として）
const EDGE_REACH = 0.35; // 押した位置が、辺からこれより近ければ、その辺を押したことにする（マスの大きさを1として）
const VERTEX_REACH = 0.38;

// 記号の絵（マスの中心 cx, cy に、■ ｜ ― を描く。太さのそろった角丸の棒）
function symbolNode(type, cx, cy) {
    const [wd, ht] = type === SQUARE ? [0.4, 0.4] : type === TALL ? [0.18, 0.62] : [0.62, 0.18];
    return svg('rect', { class: 'symbol', x: cx - wd / 2, y: cy - ht / 2, width: wd, height: ht, rx: 0.04 });
}

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('tatamibari', CSS);
    const { width: w, height: h, clues } = puzzle;
    const nh = horizontalCount(puzzle);
    let state = initial;
    let decoration = {};
    let stroke = null; // なぞっている途中 { x, y, vertices, edges, value, dragging }

    const vb = [-MARGIN, -MARGIN, w + MARGIN * 2, h + MARGIN * 2];
    const root = document.createElement('div');
    root.className = 'tatamibari';
    const board = svg('svg', { viewBox: vb.join(' '), role: 'img', 'aria-label': '盤面' });
    root.append(board);
    container.replaceChildren(root);

    board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: w, height: h }));
    const tatamiLayer = svg('g');
    board.append(tatamiLayer);
    const marks = Array.from({ length: w * h }, (_, i) => {
        const mark = svg('rect', { class: 'cell-mark', x: i % w, y: Math.floor(i / w), width: 1, height: 1 });
        board.append(mark);
        return mark;
    });
    for (let c = 1; c < w; c++) board.append(svg('line', { class: 'grid', x1: c, y1: 0, x2: c, y2: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 1; r < h; r++) board.append(svg('line', { class: 'grid', x1: 0, y1: r, x2: w, y2: r, 'vector-effect': 'non-scaling-stroke' }));
    for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) board.append(svg('circle', { class: 'dot', cx: x, cy: y, r: 0.05 }));
    clues.forEach(([cell, type]) => board.append(symbolNode(type, (cell % w) + 0.5, Math.floor(cell / w) + 0.5)));
    const edgeLayer = svg('g');
    board.append(edgeLayer);
    const topLayer = svg('g');
    board.append(topLayer);
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: w, height: h, 'vector-effect': 'non-scaling-stroke' }));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const cell = Math.floor(Math.min(width / vb[2], height / vb[3], 60));
        board.setAttribute('width', cell * vb[2]);
        board.setAttribute('height', cell * vb[3]);
    });

    let prevEdges = null; // 前に描いた線（新しく引いた線だけを軽く現れさせる）
    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        // 理由になるマス（{ why }）は点線の丸を付ける（長方形の外は、うすい色も）。枠は長方形（消す線の両側）にだけ付ける
        const lit = new Set((decoration.highlight ?? []).filter(x => typeof x === 'number'));
        const why = new Set((decoration.highlight ?? []).flatMap(x => (typeof x === 'number' ? [] : [x.why])));
        // 今のなぞりを重ねた線
        const shown = new Set(state.edges);
        const preview = new Set();
        const erasing = new Set();
        if (stroke?.edges.length) {
            stroke.edges.forEach(edge => {
                if (stroke.value === 1) { shown.add(edge); preview.add(edge); } else erasing.add(edge);
            });
        }
        // できあがった長方形は、うすく塗る
        const { regions } = regionsOf(puzzle, state.edges);
        tatamiLayer.replaceChildren(...regions.filter(region => regionOk(puzzle, region)).map(region => {
            const [top, left, bottom, right] = region.rect;
            const type = puzzle.clues[region.clues[0]][1];
            return svg('rect', { class: `tatami${type === TALL ? ' tall' : type === SQUARE ? '' : ' wide'}`, x: left, y: top, width: right - left + 1, height: bottom - top + 1 });
        }));
        const lines = [];
        const all = new Set([...shown, ...erasing]);
        for (const edge of [...all].sort((a, b) => a - b)) {
            const [x1, y1, x2, y2] = edgeEnds(puzzle, edge);
            const extra = erasing.has(edge) ? ' erasing' : preview.has(edge) ? ' preview' : prevEdges && !prevEdges.has(edge) ? ' enter' : '';
            lines.push(svg('line', { class: `edge${extra}`, x1, y1, x2, y2, 'stroke-width': 0.11 }));
        }
        edgeLayer.replaceChildren(...lines);
        prevEdges = new Set(state.edges);
        const top = [];
        const cells = [...lit];
        if (cells.length) {
            const rows = cells.map(x => Math.floor(x / w));
            const cols = cells.map(x => x % w);
            const [r1, r2, c1, c2] = [Math.min(...rows), Math.max(...rows), Math.min(...cols), Math.max(...cols)];
            top.push(svg('rect', { class: 'hint-frame', x: c1 + 0.08, y: r1 + 0.08, width: c2 - c1 + 0.84, height: r2 - r1 + 0.84, rx: 0.1, 'vector-effect': 'non-scaling-stroke' }));
        }
        why.forEach(i => top.push(svg('circle', { class: 'hint-why', cx: (i % w) + 0.5, cy: Math.floor(i / w) + 0.5, r: 0.4 })));
        topLayer.replaceChildren(...top);
        marks.forEach((mark, i) => {
            mark.classList.toggle('error', errors.has(i));
            mark.classList.toggle('recommended', lit.has(i) || why.has(i));
            mark.classList.toggle('why', why.has(i) && !lit.has(i));
        });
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
            onInput({ edges: edges.slice(), value });
            return;
        }
        if (!dragging) {
            const edge = edgeAt(x, y);
            if (edge >= 0) onInput({ edges: [edge], value: state.edges.includes(edge) ? 0 : 1 });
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
            // 新しくできた長方形は、軽くはねて現れる
            const before = new Set(regionsOf(puzzle, state.edges).regions.filter(region => regionOk(puzzle, region)).map(region => region.rect.join(',')));
            state = next;
            decoration = options;
            paint();
            const fresh = regionsOf(puzzle, next.edges).regions.filter(region => regionOk(puzzle, region) && !before.has(region.rect.join(',')));
            if (fresh.length && !options.solved) {
                const nodes = [...tatamiLayer.children];
                nodes.forEach(node => {
                    const key = [Number(node.getAttribute('y')), Number(node.getAttribute('x'))];
                    if (!fresh.some(region => region.rect[0] === key[0] && region.rect[1] === key[1])) return;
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
