/**
 * ましゅの画面
 * マスからマスへなぞると、通った辺にまとめて印を付ける（下の「線」「×」で選んだ印。なぞりの最初の辺がすでに同じ印なら、消す）
 * 辺（となり合うマスの間）を押すと、その辺に印を付ける（同じ印なら消す）。指を離したときに1つの入力として送る
 * 輪が閉じたのに解けていないときは、盤の下に理由を一言出す（まちがった輪は赤くする）
 * ヒントの光らせるもの（highlight）は辺の番号
 * つながった盤（wrap）は、盤のまわりに反対側の丸を薄く写し、端をまたぐ辺は両側に半分ずつ外へ伸ばして描く。外側へなぞると、反対側のマスへ続く
 */

import { injectStyle, el, svg, observeSize, cellsBetween } from '../common/dom.js';
import { geometryOf, pearlsDone, BLACK, LINE, CROSS, EMPTY } from './logic.js';

const CSS = `
.masyu { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.masyu svg { display: block; touch-action: none; cursor: pointer; }
.masyu .bg { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 2; }
.masyu .grid { stroke: var(--line); stroke-width: 1; }
.masyu .bg.wrap { stroke-dasharray: 5 4; }
.masyu .ghost { opacity: .3; pointer-events: none; }
.masyu .spot { fill: var(--ink-faint); opacity: .55; }
.masyu .edge { stroke: var(--ink); stroke-linecap: round; }
.masyu .edge.preview { stroke: var(--accent); }
.masyu .cross { stroke: var(--ink-soft); stroke-linecap: round; }
.masyu .cross.preview { stroke: var(--accent); }
.masyu .hint-edge { stroke: var(--hint); stroke-linecap: round; opacity: .55; }
.masyu .edge.enter, .masyu .cross.enter { animation: masyu-edge-in calc(.18s * var(--motion-scale, 1)) ease-out; }
@keyframes masyu-edge-in { from { opacity: 0; } }
.masyu .pearl-white { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 0.07; }
.masyu .pearl-black { fill: var(--ink); stroke: var(--ink); stroke-width: 0.07; }
.masyu .pearl.error .pearl-white { stroke: var(--error); stroke-width: 0.12; }
.masyu .pearl.error .pearl-black { fill: var(--error); stroke: var(--error); }
.masyu .pearl.done { opacity: .4; }
.masyu .hint-cell { fill: none; stroke: var(--hint); }
.masyu .spot.error { fill: var(--error); opacity: 1; }
.masyu.solved .bg { stroke: var(--accent-strong); }
.masyu.solved .edge { stroke: var(--accent-strong); }
.masyu.solved .cross { display: none; }
.masyu .edge.error { stroke: var(--error); }
.masyu-note { margin: 0; min-height: 1.3em; max-width: 360px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--error); font-weight: 700; }
.masyu-tools { display: flex; gap: 8px; }
.masyu-tools button { min-width: 88px; min-height: 40px; }
.masyu-tools .tool-icon { display: inline-block; width: 16px; height: 3px; margin-right: 6px; vertical-align: 3px; background: currentColor; border-radius: 2px; }
`;

const TOOLS_HEIGHT = 50; // 「線」「×」の行と、その上の隙間
const NOTE_HEIGHT = 28; // 理由の一言と、その上の隙間
const MARGIN = 0.05; // 盤面のまわりの余白（マスの大きさを1として）
const WRAP_MARGIN = 0.6; // つながった盤の余白（反対側の丸と、端をまたぐ線を描く）
const TAP_SLIP = 0.6; // 辺が1本も通らないなぞりは、動きがこれより小さければ、押したことにする
const EDGE_REACH = 0.4; // 押した位置が、辺の真ん中からこれより近ければ、その辺を押したことにする（マスの大きさを1として）

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('masyu', CSS);
    const { width: w, height: h, pearls } = puzzle;
    const geo = geometryOf(puzzle);
    let state = initial;
    let decoration = {};
    let prevShown = null; // 前に描いた印（新しく付いた印だけを軽く現れさせる）
    let mode = LINE;
    let stroke = null; // なぞっている途中 { x, y, cells, edges, value, dragging }

    const wrap = Boolean(puzzle.wrap);
    const margin = wrap ? WRAP_MARGIN : MARGIN;
    const vb = [-margin, -margin, w + margin * 2, h + margin * 2];
    const board = svg('svg', { viewBox: vb.join(' '), role: 'img', 'aria-label': '盤面' });
    board.append(svg('rect', { class: wrap ? 'bg wrap' : 'bg', x: 0, y: 0, width: w, height: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let c = 1; c < w; c++) board.append(svg('line', { class: 'grid', x1: c, y1: 0, x2: c, y2: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 1; r < h; r++) board.append(svg('line', { class: 'grid', x1: 0, y1: r, x2: w, y2: r, 'vector-effect': 'non-scaling-stroke' }));
    const center = (cell) => [(cell % w) + 0.5, Math.floor(cell / w) + 0.5];
    // 辺を描く線分。端をまたぐ辺は、両側のマスから外へ向かう2本
    const segments = (edge) => {
        const [a, b] = geo.edgeEnds[edge];
        const [ax, ay] = center(a);
        const [bx, by] = center(b);
        if (Math.abs(ax - bx) + Math.abs(ay - by) <= 1) return [[ax, ay, bx, by]];
        const [dx, dy] = ay === by ? [1, 0] : [0, 1];
        return [[ax, ay, ax + dx * 0.5, ay + dy * 0.5], [bx - dx * 0.5, by - dy * 0.5, bx, by]];
    };

    const hintLayer = svg('g');
    const markLayer = svg('g');
    const pearlLayer = svg('g');
    board.append(hintLayer, markLayer, pearlLayer);
    const spots = [];
    const pearlNodes = pearls.map((kind, cell) => {
        const [x, y] = center(cell);
        if (!kind) {
            const spot = svg('circle', { class: 'spot', cx: x, cy: y, r: 0.045 });
            pearlLayer.append(spot);
            spots[cell] = spot;
            return null;
        }
        const group = svg('g', { class: 'pearl' });
        group.append(svg('circle', { class: kind === BLACK ? 'pearl-black' : 'pearl-white', cx: x, cy: y, r: 0.3 }));
        pearlLayer.append(group);
        return group;
    });

    // 反対側の丸の写し（盤の外側の1列）
    if (wrap) {
        pearls.forEach((kind, cell) => {
            if (!kind) return;
            const [x, y] = center(cell);
            const copies = [x < 1 && [x + w, y], x > w - 1 && [x - w, y], y < 1 && [x, y + h], y > h - 1 && [x, y - h]].filter(Boolean);
            for (const [cx, cy] of copies) {
                const group = svg('g', { class: 'pearl ghost' });
                group.append(svg('circle', { class: kind === BLACK ? 'pearl-black' : 'pearl-white', cx, cy, r: 0.3 }));
                pearlLayer.append(group);
            }
        });
    }

    const lineButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'true', 'data-tool': 'line' }, [el('span', { class: 'tool-icon' }), '線']);
    const crossButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'cross' }, ['× を付ける']);
    const tools = el('div', { class: 'masyu-tools' }, [lineButton, crossButton]);
    const note = el('p', { class: 'masyu-note', 'aria-live': 'polite' });
    const root = el('div', { class: 'masyu' }, readOnly ? [board, tools] : [board, note, tools]);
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
        const unit = Math.max(12, Math.floor(Math.min(width / vb[2], available / vb[3], 64)));
        board.setAttribute('width', Math.round(unit * vb[2]));
        board.setAttribute('height', Math.round(unit * vb[3]));
    });

    // なぞりで実際に印を変える辺（別の印は書き換えない・消さない）
    const targets = () => {
        const from = state.edges[stroke.edges[0]];
        return stroke.edges.filter((edge, k) => k === 0 || state.edges[edge] === (stroke.value === EMPTY ? from : EMPTY));
    };

    const paint = () => {
        const loopEdges = new Set((decoration.errors ?? []).filter(x => x.kind === 'loop').map(x => x.index));
        note.textContent = (decoration.errors ?? []).find(x => x.kind === 'reason')?.text ?? '';
        const shown = state.edges.slice();
        const preview = new Set();
        if (stroke?.edges.length) targets().forEach(edge => { shown[edge] = stroke.value; preview.add(edge); });
        const marks = [];
        shown.forEach((value, edge) => {
            const entered = prevShown && value !== EMPTY && value !== prevShown[edge] && !preview.has(edge);
            const extra = preview.has(edge) ? ' preview' : entered ? ' enter' : '';
            if (value === EMPTY) return;
            const parts = segments(edge);
            for (const [x1, y1, x2, y2] of parts) {
                if (value === LINE) marks.push(svg('line', { class: `edge${extra}${loopEdges.has(edge) && !preview.size ? ' error' : ''}`, x1, y1, x2, y2, 'stroke-width': 0.14 }));
                else {
                    // 端をまたぐ辺の × は、盤の端の上に付ける
                    const cx = parts.length > 1 ? (x1 % 1 === 0 ? x1 : x2 % 1 === 0 ? x2 : (x1 + x2) / 2) : (x1 + x2) / 2;
                    const cy = parts.length > 1 ? (y1 % 1 === 0 ? y1 : y2 % 1 === 0 ? y2 : (y1 + y2) / 2) : (y1 + y2) / 2;
                    const d = 0.12;
                    marks.push(svg('path', { class: `cross${extra}`, d: `M${cx - d} ${cy - d}L${cx + d} ${cy + d}M${cx + d} ${cy - d}L${cx - d} ${cy + d}`, 'stroke-width': 0.055 }));
                }
            }
        });
        markLayer.replaceChildren(...marks);
        hintLayer.replaceChildren(...(decoration.highlight ?? []).flatMap(item => {
            // 根拠のマス（丸）は輪で囲み、辺は太い線で光らせる
            if (typeof item === 'object') {
                const [cx, cy] = center(item.cell);
                return svg('circle', { class: 'hint-cell recommended', cx, cy, r: 0.42, 'stroke-width': 0.09 });
            }
            return segments(item).map(([x1, y1, x2, y2]) => svg('line', { class: 'hint-edge recommended', x1, y1, x2, y2, 'stroke-width': 0.34 }));
        }));
        const errors = decoration.errors ?? [];
        const errorPearls = new Set(errors.filter(x => x.kind === 'pearl').map(x => x.index));
        const errorCells = new Set(errors.filter(x => x.kind === 'vertex').map(x => x.index));
        const done = new Set(pearlsDone(puzzle, state.edges.map(v => v === LINE)));
        pearlNodes.forEach((node, cell) => {
            if (node) {
                const wrong = errorPearls.has(cell) || errorCells.has(cell);
                node.classList.toggle('error', wrong);
                node.classList.toggle('done', !wrong && done.has(cell));
            }
            else spots[cell].classList.toggle('error', errorCells.has(cell));
        });
        root.classList.toggle('solved', Boolean(decoration.solved));
        prevShown = shown;
    };

    // 画面の位置を、盤面の座標（マスの大きさを1として、左上のマスの左上が 0, 0）にする
    const toBoard = (event) => {
        const rect = board.getBoundingClientRect();
        return [(event.clientX - rect.left) / rect.width * vb[2] + vb[0], (event.clientY - rect.top) / rect.height * vb[3] + vb[1]];
    };
    // 盤の外の位置は、いちばん近いマスの中にする（つながった盤は、外側の1マスまで反対側のマスとして使う）
    const out = wrap ? 1 : 0;
    const onBoard = ([x, y]) => [Math.min(w + out - 1e-6, Math.max(-out, x)), Math.min(h + out - 1e-6, Math.max(-out, y))];
    const cellOf = (c, r) => (wrap
        ? ((r + h) % h) * w + (c + w) % w
        : Math.min(h - 1, Math.max(0, r)) * w + Math.min(w - 1, Math.max(0, c)));
    const cellAt = (x, y) => cellOf(Math.floor(x), Math.floor(y));
    // 押した所のマスの4辺のうち、真ん中がいちばん近い辺。どれも遠ければ（マスの真ん中など）どの辺にもしない
    const edgeAt = (x, y) => {
        const [px, py] = onBoard([x, y]);
        const cell = cellAt(px, py);
        const [cx, cy] = wrap ? [Math.floor(px) + 0.5, Math.floor(py) + 0.5] : center(cell);
        const offsets = [[0, -0.5], [0.5, 0], [0, 0.5], [-0.5, 0]];
        let best = -1;
        let bestDistance = EDGE_REACH;
        geo.cellEdges[cell].forEach((edge, k) => {
            if (edge < 0) return;
            const d = Math.hypot(px - cx - offsets[k][0], py - cy - offsets[k][1]);
            if (d < bestDistance) {
                best = edge;
                bestDistance = d;
            }
        });
        return best;
    };
    const edgeBetween = (a, b) => geo.vertexEdges[a].find(edge => geo.edgeEnds[edge].includes(b)) ?? -1;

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
        // つながった盤で端をまたいで隣り合うマスは、そのまま1歩
        const jump = wrap && edgeBetween(last, cell) >= 0;
        let changed = false;
        for (let at = last; at !== cell;) {
            const next = jump ? cell : at + step;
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
        stroke = { pointer: event.pointerId, x, y, cells: [cellAt(x, y)], edges: [], value: mode, dragging: false, moved: 0, at: [x, y] };
    });
    board.addEventListener('pointermove', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても角が抜けないように、まとめて届く途中の位置も使い、前の位置からの間で通ったマスを順にたどる
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const [x, y] = toBoard(point);
            stroke.moved = Math.max(stroke.moved, Math.hypot(x - stroke.x, y - stroke.y));
            if (!stroke.dragging && Math.hypot(x - stroke.x, y - stroke.y) < 0.4) continue;
            stroke.dragging = true;
            for (const [c, r] of cellsBetween(...onBoard(stroke.at), ...onBoard([x, y]))) {
                if (extend(cellOf(c, r))) changed = true;
            }
            stroke.at = [x, y];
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
            onInput({ edges, value });
            return;
        }
        if (!dragging || moved < TAP_SLIP) {
            const edge = edgeAt(x, y);
            if (edge >= 0) onInput({ edges: [edge], value: state.edges[edge] === mode ? EMPTY : mode });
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
