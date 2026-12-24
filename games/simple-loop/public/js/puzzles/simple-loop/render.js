/**
 * シンプルループの画面
 * 下の「線」「×」で、付けるものを選ぶ。マスからマスへなぞると、通った辺にまとめて印を付ける（なぞりの最初の辺がすでに同じ印なら、消す）。辺（となり合うマスの間）を押しても付けられる（同じ印なら消す）
 * 黒マス（通れないマス）には、線も印も付けられない。指を離したときに1つの入力として送る
 * ヒントの光らせるもの（highlight）は { k: 'c' | 'e' | 'x', i } の配列（k が c ならマス、e なら辺の番号、x は理由にした × の候補の辺の番号）
 * × の候補は、ヒントの色の破線の丸と × で描く（自分で付けた × とは見分けられる。盤の状態には入らない）
 */

import { injectStyle, el, svg, observeSize, cellsBetween } from '../common/dom.js';
import { geometryOf, modelOf, LINE, CROSS, EMPTY } from './logic.js';

const CSS = `
.simple-loop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.simple-loop svg { display: block; touch-action: none; cursor: pointer; }
.simple-loop .bg { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 2; }
.simple-loop .grid { stroke: var(--line); stroke-width: 1; }
.simple-loop .block { fill: var(--ink); }
.simple-loop .pad { fill: var(--ink-soft); opacity: .5; }
.simple-loop .err-cell { fill: var(--error); opacity: .22; }
.simple-loop .edge { stroke: var(--ink); stroke-linecap: round; }
.simple-loop .edge.preview { stroke: var(--accent); }
.simple-loop .cross { stroke: var(--ink-soft); stroke-linecap: round; }
.simple-loop .cross.preview { stroke: var(--accent); }
.simple-loop .hint-edge { stroke: var(--hint); stroke-linecap: round; opacity: .55; }
.simple-loop .hint-cell { fill: var(--hint); opacity: .4; }
.simple-loop .hint-cross-ring { fill: var(--cell-bg); stroke: var(--hint); stroke-dasharray: .09 .06; }
.simple-loop .hint-cross { fill: none; stroke: var(--hint); stroke-linecap: round; }
.simple-loop .edge.enter, .simple-loop .cross.enter { animation: simple-loop-edge-in calc(.18s * var(--motion-scale, 1)) ease-out; }
@keyframes simple-loop-edge-in { from { opacity: 0; } }
.simple-loop.solved .bg { stroke: var(--accent-strong); }
.simple-loop.solved .edge { stroke: var(--accent-strong); }
.simple-loop.solved .cross { display: none; }
.simple-loop-tools { display: flex; gap: 8px; }
.simple-loop-tools button { min-width: 76px; min-height: 44px; padding-left: 10px; padding-right: 10px; }
.simple-loop-tools .tool-icon { display: inline-block; width: 16px; height: 3px; margin-right: 6px; vertical-align: 3px; background: currentColor; border-radius: 2px; }
`;

const TOOLS_HEIGHT = 54; // ツールの行と、その上の隙間
const MARGIN = 0.05; // 盤面のまわりの余白（マスの大きさを1として）
const EDGE_REACH = 0.4; // 押した位置が、辺の真ん中からこれより近ければ、その辺を押したことにする（マスの大きさを1として）

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('simple-loop', CSS);
    const { width: w, height: h } = puzzle;
    const geo = geometryOf(puzzle);
    const model = modelOf(puzzle);
    let state = initial;
    let decoration = {};
    let prevShown = null; // 前に描いた印（新しく付いた印だけを軽く現れさせる）
    let mode = 'line';
    let stroke = null; // なぞっている途中 { x, y, cells, edges, value, dragging }

    const vb = [-MARGIN, -MARGIN, w + MARGIN * 2, h + MARGIN * 2];
    const board = svg('svg', { viewBox: vb.join(' '), role: 'img', 'aria-label': '盤面' });
    board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: w, height: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let c = 1; c < w; c++) board.append(svg('line', { class: 'grid', x1: c, y1: 0, x2: c, y2: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 1; r < h; r++) board.append(svg('line', { class: 'grid', x1: 0, y1: r, x2: w, y2: r, 'vector-effect': 'non-scaling-stroke' }));
    const center = (cell) => [(cell % w) + 0.5, Math.floor(cell / w) + 0.5];
    const edgeXY = (edge) => {
        const [a, b] = geo.edgeEnds[edge];
        return [...center(a), ...center(b)];
    };

    // 黒マス（動かないので、最初に描く）と、白マスの中心の点（線が通る目印）
    const blockLayer = svg('g');
    for (let cell = 0; cell < geo.cellCount; cell++) {
        const [x, y] = center(cell);
        if (model.isBlock[cell]) blockLayer.append(svg('rect', { class: 'block', x: x - 0.5 + 0.03, y: y - 0.5 + 0.03, width: 0.94, height: 0.94, rx: 0.08 }));
        else blockLayer.append(svg('circle', { class: 'pad', cx: x, cy: y, r: 0.07 }));
    }
    const errLayer = svg('g');
    const hintLayer = svg('g');
    const markLayer = svg('g');
    board.append(blockLayer, errLayer, hintLayer, markLayer);

    const toolButton = (id, children) => el('button', { type: 'button', class: 'tool', 'aria-pressed': String(id === mode), 'data-tool': id }, children);
    const buttons = {
        line: toolButton('line', [el('span', { class: 'tool-icon' }), '線']),
        cross: toolButton('cross', ['×'])
    };
    const tools = el('div', { class: 'simple-loop-tools' }, Object.values(buttons));
    const root = el('div', { class: 'simple-loop' }, [board, tools]);
    container.replaceChildren(root);
    if (readOnly) tools.hidden = true;

    const setMode = (next) => {
        mode = next;
        for (const [id, button] of Object.entries(buttons)) button.setAttribute('aria-pressed', String(id === mode));
    };
    for (const [id, button] of Object.entries(buttons)) button.addEventListener('click', () => setMode(id));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const available = readOnly ? height : height - TOOLS_HEIGHT;
        const unit = Math.max(12, Math.floor(Math.min(width / vb[2], available / vb[3], 64)));
        board.setAttribute('width', Math.round(unit * vb[2]));
        board.setAttribute('height', Math.round(unit * vb[3]));
    });

    const cellRect = (cell, cls, inset = 0) => {
        const [x, y] = center(cell);
        return svg('rect', { class: cls, x: x - 0.5 + inset, y: y - 0.5 + inset, width: 1 - inset * 2, height: 1 - inset * 2, rx: inset ? 0.1 : 0 });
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
        const errorCells = new Set(errors.filter(x => x.kind === 'vertex' || x.kind === 'loop').map(x => x.index));

        const marks = [];
        shown.forEach((value, edge) => {
            const [x1, y1, x2, y2] = edgeXY(edge);
            const entered = prevShown && value !== EMPTY && value !== prevShown[edge] && !preview.has(edge);
            const extra = preview.has(edge) ? ' preview' : entered ? ' enter' : '';
            if (value === LINE) marks.push(svg('line', { class: `edge${extra}`, x1, y1, x2, y2, 'stroke-width': 0.14 }));
            else if (value === CROSS) {
                const cx = (x1 + x2) / 2;
                const cy = (y1 + y2) / 2;
                const d = 0.12;
                marks.push(svg('path', { class: `cross${extra}`, d: `M${cx - d} ${cy - d}L${cx + d} ${cy + d}M${cx + d} ${cy - d}L${cx - d} ${cy + d}`, 'stroke-width': 0.055 }));
            }
        });
        markLayer.replaceChildren(...marks);

        errLayer.replaceChildren(...[...errorCells].map(cell => cellRect(cell, 'err-cell')));

        hintLayer.replaceChildren(...(decoration.highlight ?? []).flatMap((item) => {
            if (item?.k === 'x' && item.i >= 0 && item.i < geo.edgeCount) {
                const [x1, y1, x2, y2] = edgeXY(item.i);
                const cx = (x1 + x2) / 2;
                const cy = (y1 + y2) / 2;
                const d = 0.11;
                return [
                    svg('circle', { class: 'hint-cross-ring recommended', cx, cy, r: 0.2, 'stroke-width': 0.035 }),
                    svg('path', { class: 'hint-cross', d: `M${cx - d} ${cy - d}L${cx + d} ${cy + d}M${cx + d} ${cy - d}L${cx - d} ${cy + d}`, 'stroke-width': 0.075 })
                ];
            }
            if (item?.k === 'e' && item.i >= 0 && item.i < geo.edgeCount) {
                const [x1, y1, x2, y2] = edgeXY(item.i);
                return [svg('line', { class: 'hint-edge recommended', x1, y1, x2, y2, 'stroke-width': 0.34 })];
            }
            if (item?.k === 'c' && item.i >= 0 && item.i < geo.cellCount) return [cellRect(item.i, 'hint-cell recommended', 0.04)];
            return [];
        }));
        root.classList.toggle('solved', Boolean(decoration.solved));
        prevShown = shown;
    };

    // 画面の位置を、盤面の座標（マスの大きさを1として、左上のマスの左上が 0, 0）にする
    const toBoard = (event) => {
        const rect = board.getBoundingClientRect();
        return [(event.clientX - rect.left) / rect.width * vb[2] + vb[0], (event.clientY - rect.top) / rect.height * vb[3] + vb[1]];
    };
    // 盤の外の位置は、いちばん近いマスの中にする
    const onBoard = ([x, y]) => [Math.min(w - 1e-6, Math.max(0, x)), Math.min(h - 1e-6, Math.max(0, y))];
    const cellAt = (x, y) => {
        const c = Math.min(w - 1, Math.max(0, Math.floor(x)));
        const r = Math.min(h - 1, Math.max(0, Math.floor(y)));
        return r * w + c;
    };
    // 押した所のマスの4辺のうち、真ん中がいちばん近い辺。どれも遠ければ（マスの真ん中など）どの辺にもしない。ヒントのマスにつながる辺は選ばない
    const edgeAt = (x, y) => {
        let best = -1;
        let bestDistance = EDGE_REACH;
        for (const edge of geo.cellEdges[cellAt(x, y)]) {
            if (edge < 0 || model.blocked[edge]) continue;
            const [x1, y1, x2, y2] = edgeXY(edge);
            const d = Math.hypot(x - (x1 + x2) / 2, y - (y1 + y2) / 2);
            if (d < bestDistance) {
                best = edge;
                bestDistance = d;
            }
        }
        return best;
    };
    const edgeBetween = (a, b) => geo.vertexEdges[a].find(edge => geo.edgeEnds[edge].includes(b)) ?? -1;
    const markValue = () => (mode === 'cross' ? CROSS : LINE);

    // なぞり：今いるマスが、最後のマスと同じ行・列なら、間の辺をまとめて足す。1つ前のマスに戻ったら、最後の辺を外す
    const extend = (cell) => {
        const path = stroke.cells;
        const last = path[path.length - 1];
        if (cell === last) return false;
        if (path.length >= 2 && cell === path[path.length - 2]) {
            path.pop();
            stroke.edges.pop();
            return true;
        }
        const [lx, ly] = [last % w, Math.floor(last / w)];
        const [x, y] = [cell % w, Math.floor(cell / w)];
        if (lx !== x && ly !== y) return false;
        const step = lx === x ? Math.sign(y - ly) * w : Math.sign(x - lx);
        let changed = false;
        for (let at = last; at !== cell;) {
            const next = at + step;
            const edge = edgeBetween(at, next);
            if (edge < 0 || model.blocked[edge] || stroke.edges.includes(edge)) break;
            if (!stroke.edges.length) stroke.value = state.edges[edge] === markValue() ? EMPTY : markValue();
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
        stroke = { pointer: event.pointerId, x, y, cells: [cellAt(x, y)], edges: [], value: markValue(), dragging: false, at: [x, y] };
    });
    board.addEventListener('pointermove', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても角が抜けないように、まとめて届く途中の位置も使い、前の位置からの間で通ったマスを順にたどる
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const [x, y] = toBoard(point);
            if (!stroke.dragging && Math.hypot(x - stroke.x, y - stroke.y) < 0.4) continue;
            stroke.dragging = true;
            for (const [c, r] of cellsBetween(...onBoard(stroke.at), ...onBoard([x, y]))) {
                if (extend(r * w + c)) changed = true;
            }
            stroke.at = [x, y];
        }
        if (changed) paint();
    });
    const finish = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const edges = stroke.edges.length ? targets() : [];
        const { value, dragging, x, y } = stroke;
        stroke = null;
        if (edges.length) {
            paint();
            onInput({ edges, value });
            return;
        }
        if (!dragging) {
            const edge = edgeAt(x, y);
            if (edge >= 0) onInput({ edges: [edge], value: state.edges[edge] === markValue() ? EMPTY : markValue() });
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
