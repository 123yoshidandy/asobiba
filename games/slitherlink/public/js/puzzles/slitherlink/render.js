/**
 * スリザーリンクの画面
 * 辺を押すと、下の「線」「×」で選んだ印を付ける（同じ印なら消す）。点から点へなぞると、通った辺にまとめて付ける
 * 付けるなぞりは印のない辺だけ（と最初の辺）、最初の辺がすでに同じ印なら、同じ印の辺だけを消す。指を離したときに1つの入力として送る
 * 2本目の指は使わず、ブラウザに取り消されたなぞりは捨てる
 * 本数がそろった数字（0 を含む）を押すと、残りの辺にまとめて × を付ける（もう一度押すと消す）
 * ヒントの光らせるもの（highlight）は { k: 'e'|'c'|'v'|'x', i }（引く辺・根拠のマスと点・根拠の × の辺）
 * 輪が閉じたのに解けていないときは、輪を赤くして、盤の下に理由を一言出す
 */

import { injectStyle, el, svg, observeSize, cellsBetween } from '../common/dom.js';
import { geometryOf, LINE, CROSS, EMPTY, GENERATOR_VERSION } from './logic.js';

const CSS = `
.slither { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.slither svg { display: block; touch-action: none; cursor: pointer; }
.slither .bg { fill: var(--cell-bg); stroke: none; }
.slither .clue { fill: var(--ink); font-weight: 700; text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.slither .clue.done { fill: var(--ink-faint); }
.slither .clue.error { fill: var(--error); }
.slither .dot { fill: var(--ink); }
.slither .dot.error { fill: var(--error); }
.slither .edge { stroke: var(--ink); stroke-linecap: round; }
.slither .edge.preview { stroke: var(--accent); }
.slither .cross { stroke: var(--ink-soft); stroke-linecap: round; }
.slither .cross.preview { stroke: var(--accent); }
.slither .hint-edge { stroke: var(--hint); stroke-linecap: round; opacity: .55; }
.slither .hint-cell { fill: var(--hint); opacity: .28; }
.slither .hint-vertex { fill: none; stroke: var(--hint); }
.slither .hint-cross { stroke: var(--hint); stroke-linecap: round; opacity: .6; }
.slither .edge.error { stroke: var(--error); }
.slither-note { margin: 0; min-height: 1.3em; max-width: 360px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--error); font-weight: 700; }
.slither .edge.enter, .slither .cross.enter { animation: edge-in calc(.18s * var(--motion-scale, 1)) ease-out; }
@keyframes edge-in { from { opacity: 0; } }
.slither.solved .edge { stroke: var(--accent-strong); }
.slither.solved .cross { display: none; }
.slither-tools { display: flex; gap: 8px; }
.slither-tools button { min-width: 88px; min-height: 40px; }
.slither-tools .tool-icon { display: inline-block; width: 16px; height: 3px; margin-right: 6px; vertical-align: 3px; background: currentColor; border-radius: 2px; }
`;

const TOOLS_HEIGHT = 50; // 「線」「×」の行と、その上の隙間
const NOTE_HEIGHT = 28; // 理由の一言と、その上の隙間
const MARGIN = 0.4; // 盤面のまわりの余白（マスの大きさを1として）
const EDGE_REACH = 0.42; // 押した位置が、辺からこれより近ければ、その辺を押したことにする（マスの大きさを1として）
const CLUE_REACH = 0.25; // マスの真ん中から縦横ともこれより近ければ、数字を押したことにする
// 六角・三角の盤：辺・数字・点の当たりの大きさと、数字の文字の大きさ
const SHAPE_REACH = { hex: { edge: 0.27, clue: 0.25, vertex: 0.25, font: 0.46 }, tri: { edge: 0.24, clue: 0.2, vertex: 0.3, font: 0.42 } };
const TAP_SLIP = 0.6; // 辺が1本も通らないなぞりは、動きがこれより小さければ、押したことにする

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('slitherlink', CSS);
    const { width: w, height: h, clues } = puzzle;
    const geo = geometryOf(puzzle);
    let state = initial;
    let decoration = {};
    let prevShown = null; // 前に描いた印（新しく付いた印だけを軽く現れさせる）
    let mode = LINE;
    let stroke = null; // なぞっている途中 { pointer, x, y, vertices, edges, value, dragging }

    const reach = SHAPE_REACH[puzzle.shape] ?? null;
    const boardWidth = reach ? Math.max(...geo.pos.map(p => p[0])) : w;
    const boardHeight = reach ? Math.max(...geo.pos.map(p => p[1])) : h;
    const centers = reach
        ? geo.polygons.map(points => [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length])
        : clues.map((_, cell) => [(cell % w) + 0.5, Math.floor(cell / w) + 0.5]);
    const vb = [-MARGIN, -MARGIN, boardWidth + MARGIN * 2, boardHeight + MARGIN * 2];
    const board = svg('svg', { viewBox: vb.join(' '), role: 'img', 'aria-label': '盤面' });
    if (reach) board.append(...geo.polygons.map(points => svg('polygon', { class: 'bg', points: points.join(' ') })));
    else board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: w, height: h }));
    const vertexXY = (v) => (reach ? geo.pos[v] : [v % (w + 1), Math.floor(v / (w + 1))]);
    const edgeXY = (edge) => {
        const [a, b] = geo.edgeEnds[edge];
        return [...vertexXY(a), ...vertexXY(b)];
    };

    const clueNodes = clues.map((clue, cell) => {
        if (clue === null) return null;
        const node = svg('text', { class: 'clue', x: centers[cell][0], y: centers[cell][1] + 0.03, 'font-size': reach?.font ?? 0.62 });
        node.textContent = String(clue);
        board.append(node);
        return node;
    });
    const hintLayer = svg('g');
    const markLayer = svg('g');
    const dotLayer = svg('g');
    board.append(hintLayer, markLayer, dotLayer);
    const dots = Array.from({ length: geo.vertexCount }, (_, v) => {
        const [x, y] = vertexXY(v);
        const dot = svg('circle', { class: 'dot', cx: x, cy: y, r: 0.07 });
        dotLayer.append(dot);
        return dot;
    });

    const lineButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'true', 'data-tool': 'line' }, [el('span', { class: 'tool-icon' }), '線']);
    const crossButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'cross' }, ['× を付ける']);
    const tools = el('div', { class: 'slither-tools' }, [lineButton, crossButton]);
    const note = el('p', { class: 'slither-note', 'aria-live': 'polite' });
    const root = el('div', { class: 'slither' }, readOnly ? [board, tools] : [board, note, tools]);
    container.replaceChildren(root);
    if (readOnly) tools.hidden = true;

    const setMode = (next) => {
        mode = next;
        lineButton.setAttribute('aria-pressed', String(mode === LINE));
        crossButton.setAttribute('aria-pressed', String(mode === CROSS));
    };
    lineButton.addEventListener('click', () => setMode(LINE));
    crossButton.addEventListener('click', () => setMode(CROSS));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const available = readOnly ? height : height - TOOLS_HEIGHT - NOTE_HEIGHT;
        const unit = Math.max(12, Math.floor(Math.min(width / vb[2], available / vb[3], 60)));
        board.setAttribute('width', Math.round(unit * vb[2]));
        board.setAttribute('height', Math.round(unit * vb[3]));
    });

    // 辺の真ん中の ×。スマホのむずかしい（1マス 30px ほど）でも見える大きさにする
    const crossPath = (className, x1, y1, x2, y2) => {
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        const d = 0.12;
        return svg('path', { class: className, d: `M${cx - d} ${cy - d}L${cx + d} ${cy + d}M${cx + d} ${cy - d}L${cx - d} ${cy + d}`, 'stroke-width': 0.055 });
    };

    // なぞりで実際に印を変える辺（別の印は書き換えない・消さない）
    const targets = () => {
        const from = state.edges[stroke.edges[0]];
        return stroke.edges.filter((edge, k) => k === 0 || state.edges[edge] === (stroke.value === EMPTY ? from : EMPTY));
    };

    const paint = () => {
        const shown = state.edges.slice();
        const preview = new Set();
        if (stroke?.edges.length) targets().forEach(edge => { shown[edge] = stroke.value; preview.add(edge); });
        const errors = decoration.errors ?? [];
        const loopEdges = new Set(errors.filter(x => x.kind === 'loop').map(x => x.index));
        const marks = [];
        shown.forEach((value, edge) => {
            const [x1, y1, x2, y2] = edgeXY(edge);
            const entered = prevShown && value !== EMPTY && value !== prevShown[edge] && !preview.has(edge);
            const extra = preview.has(edge) ? ' preview' : entered ? ' enter' : '';
            if (value === LINE) marks.push(svg('line', { class: `edge${extra}${loopEdges.has(edge) && !preview.size ? ' error' : ''}`, x1, y1, x2, y2, 'stroke-width': 0.12 }));
            else if (value === CROSS) marks.push(crossPath(`cross${extra}`, x1, y1, x2, y2));
        });
        markLayer.replaceChildren(...marks);
        hintLayer.replaceChildren(...(decoration.highlight ?? []).map(({ k, i }) => {
            if (k === 'c' && reach) {
                const [cx, cy] = centers[i];
                return svg('polygon', { class: 'hint-cell recommended', points: geo.polygons[i].map(([x, y]) => [cx + (x - cx) * 0.76, cy + (y - cy) * 0.76]).join(' ') });
            }
            if (k === 'c') return svg('rect', { class: 'hint-cell recommended', x: (i % w) + 0.12, y: Math.floor(i / w) + 0.12, width: 0.76, height: 0.76, rx: 0.12 });
            if (k === 'v') {
                const [x, y] = vertexXY(i);
                return svg('circle', { class: 'hint-vertex recommended', cx: x, cy: y, r: 0.2, 'stroke-width': 0.08 });
            }
            const [x1, y1, x2, y2] = edgeXY(i);
            if (k === 'x') return shown[i] === EMPTY ? crossPath('hint-cross', x1, y1, x2, y2) : svg('g');
            return svg('line', { class: 'hint-edge recommended', x1, y1, x2, y2, 'stroke-width': 0.3 });
        }));
        note.textContent = errors.find(x => x.kind === 'reason')?.text ?? '';
        const errorCells = new Set(errors.filter(x => x.kind === 'cell').map(x => x.index));
        const errorVertices = new Set(errors.filter(x => x.kind === 'vertex').map(x => x.index));
        clueNodes.forEach((node, cell) => {
            if (!node) return;
            const lines = geo.cellEdges[cell].filter(edge => state.edges[edge] === LINE).length;
            // 0 は最初から本数が合っているので、4辺すべてに × を付けたときだけ薄くする
            const done = clues[cell] > 0 ? lines === clues[cell] : geo.cellEdges[cell].every(edge => state.edges[edge] === CROSS);
            node.classList.toggle('done', done);
            node.classList.toggle('error', errorCells.has(cell));
        });
        dots.forEach((dot, v) => dot.classList.toggle('error', errorVertices.has(v)));
        root.classList.toggle('solved', Boolean(decoration.solved));
        prevShown = shown;
    };

    // 画面の位置を、盤面の座標（マスの大きさを1として、左上の点が 0, 0）にする
    const toBoard = (event) => {
        const rect = board.getBoundingClientRect();
        return [(event.clientX - rect.left) / rect.width * vb[2] + vb[0], (event.clientY - rect.top) / rect.height * vb[3] + vb[1]];
    };
    // 点を中心にした1マス四方を1つのマスと数える座標にする（盤の外は、いちばん近い点の範囲にする）
    const aroundVertex = ([x, y]) => [Math.min(w + 1 - 1e-6, Math.max(0, x + 0.5)), Math.min(h + 1 - 1e-6, Math.max(0, y + 0.5))];
    const vertexAt = (x, y) => {
        if (reach) {
            let best = { v: 0, d: Infinity };
            geo.pos.forEach(([px, py], v) => {
                const d = Math.hypot(x - px, y - py);
                if (d < best.d) best = { v, d };
            });
            return best;
        }
        const c = Math.min(w, Math.max(0, Math.round(x)));
        const r = Math.min(h, Math.max(0, Math.round(y)));
        return { v: r * (w + 1) + c, d: Math.hypot(x - c, y - r) };
    };
    // いちばん近い辺
    const edgeAt = (x, y) => {
        if (reach) {
            // 線分までの距離がいちばん近い辺
            let best = -1;
            let near = reach.edge;
            geo.edgeEnds.forEach(([a, b], edge) => {
                const [ax, ay] = geo.pos[a];
                const [bx, by] = geo.pos[b];
                const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
                const d = Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t);
                if (d < near) [best, near] = [edge, d];
            });
            return best;
        }
        const hr = Math.round(y);
        const hc = Math.floor(x);
        const vc = Math.round(x);
        const vr = Math.floor(y);
        const options = [];
        if (hr >= 0 && hr <= h && hc >= 0 && hc < w) options.push([Math.abs(y - hr), hr * w + hc]);
        if (vc >= 0 && vc <= w && vr >= 0 && vr < h) options.push([Math.abs(x - vc), geo.horizontal + vr * (w + 1) + vc]);
        options.sort((a, b) => a[0] - b[0]);
        // 辺から EDGE_REACH マスまでを押せる所にする（線の両側に、むずかしいでも 12px ほど）。マスの真ん中や数字を押しても、どの辺にもしない
        return options.length && options[0][0] < EDGE_REACH ? options[0][1] : -1;
    };
    const edgeBetween = (a, b) => geo.vertexEdges[a].find(edge => geo.edgeEnds[edge].includes(b)) ?? -1;

    // 数字の上を押したとき、本数がそろっていれば、残りの辺の × をまとめて付ける（残りがなければ消す）。当てはまらなければ null
    const clueInput = (x, y) => {
        const limit = reach?.clue ?? CLUE_REACH;
        const cell = centers.findIndex(([cx, cy]) => Math.abs(x - cx) <= limit && Math.abs(y - cy) <= limit);
        if (cell < 0) return null;
        const around = geo.cellEdges[cell];
        if (clues[cell] === null || around.filter(edge => state.edges[edge] === LINE).length !== clues[cell]) return null;
        const open = around.filter(edge => state.edges[edge] === EMPTY);
        if (open.length) return { edges: open, value: CROSS, v: GENERATOR_VERSION };
        const crossed = around.filter(edge => state.edges[edge] === CROSS);
        return crossed.length ? { edges: crossed, value: EMPTY, v: GENERATOR_VERSION } : null;
    };

    // なぞり：今いる点が、最後の点と同じ行・列なら、間の辺をまとめて足す。1つ前の点に戻ったら、最後の辺を外す
    const extend = (v) => {
        const path = stroke.vertices;
        const last = path[path.length - 1];
        if (v === last) return false;
        if (path.length >= 2 && v === path[path.length - 2]) {
            path.pop();
            stroke.edges.pop();
            return true;
        }
        if (reach) {
            // 六角・三角は、辺でつながる点だけを足す
            const edge = edgeBetween(last, v);
            if (edge < 0 || stroke.edges.includes(edge)) return false;
            if (!stroke.edges.length) stroke.value = state.edges[edge] === mode ? EMPTY : mode;
            stroke.edges.push(edge);
            path.push(v);
            return true;
        }
        const [lx, ly] = vertexXY(last);
        const [x, y] = vertexXY(v);
        if (lx !== x && ly !== y) return false;
        const step = lx === x ? Math.sign(y - ly) * (w + 1) : Math.sign(x - lx);
        let changed = false;
        for (let at = last; at !== v;) {
            const next = at + step;
            const edge = edgeBetween(at, next);
            if (edge < 0 || stroke.edges.includes(edge)) break;
            if (!stroke.edges.length) stroke.value = state.edges[edge] === mode ? EMPTY : mode;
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
        stroke = { pointer: event.pointerId, x, y, vertices: [vertexAt(x, y).v], edges: [], value: mode, dragging: false, moved: 0, at: [x, y], passed: [] };
    });
    board.addEventListener('pointermove', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても角が抜けないように、まとめて届く途中の位置も使う。指が通った点の範囲（点を中心にした1マス四方）を順にためておき、
        // 点の近くに来たら、ためた順につなぐ（マスの真ん中あたりをさまようだけでは、何も付かない）
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const [x, y] = toBoard(point);
            stroke.moved = Math.max(stroke.moved, Math.hypot(x - stroke.x, y - stroke.y));
            if (!stroke.dragging && stroke.moved < 0.4) continue;
            stroke.dragging = true;
            if (reach) {
                // 途中の位置も細かく調べて、近くを通った点を順につなぐ
                const [ax, ay] = stroke.at;
                const steps = Math.max(1, Math.ceil(Math.hypot(x - ax, y - ay) / 0.1));
                for (let i = 1; i <= steps; i++) {
                    const near = vertexAt(ax + ((x - ax) * i) / steps, ay + ((y - ay) * i) / steps);
                    if (near.d < reach.vertex && extend(near.v)) changed = true;
                }
                stroke.at = [x, y];
                continue;
            }
            for (const [c, r] of cellsBetween(...aroundVertex(stroke.at), ...aroundVertex([x, y]))) stroke.passed.push(r * (w + 1) + c);
            stroke.at = [x, y];
            if (vertexAt(x, y).d >= 0.38) continue;
            for (const v of stroke.passed) {
                if (extend(v)) changed = true;
            }
            stroke.passed = [];
        }
        if (changed) paint();
    });
    const finish = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const edges = stroke.edges.length ? targets() : [];
        const { value, dragging, moved, x, y } = stroke;
        stroke = null;
        if (edges.length) {
            paint();
            onInput({ edges, value, v: GENERATOR_VERSION });
            return;
        }
        if (!dragging || moved < TAP_SLIP) {
            const input = clueInput(x, y);
            const edge = input ? -1 : edgeAt(x, y);
            if (input) onInput(input);
            else if (edge >= 0) onInput({ edges: [edge], value: state.edges[edge] === mode ? EMPTY : mode, v: GENERATOR_VERSION });
        }
        paint();
    };
    board.addEventListener('pointerup', finish);
    board.addEventListener('pointercancel', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        stroke = null;
        paint();
    });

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
