/**
 * カントリーロードの画面
 * 太い線で国を分けて、数字は、国のいちばん小さいマス（左上）の隅に出す。下の「線」「×」で、付けるものを選ぶ。マスからマスへなぞると、
 * 通った辺にまとめて印を付ける（なぞりの最初の辺がすでに同じ印なら、消す）。辺（となり合うマスの間）を押しても付けられる（同じ印なら消す）
 * 指を離したときに1つの入力として送る
 * 輪が閉じたのに誤りのときは、反するルールの該当箇所（マス・国）を赤くし、どのルールに反するかを、盤の下に一言で出す（errors の reason）
 * ヒントの光らせるもの（highlight）は { k: 'c' | 'e' | 'r' | 'x', i } の配列（k が c ならマス、e なら辺、r なら国の番号、x なら根拠の × を描く辺）
 */

import { injectStyle, el, svg, observeSize, cellsBetween } from '../common/dom.js';
import { geometryOf, modelOf, LINE, CROSS, EMPTY, GENERATOR_VERSION } from './logic.js';

const CSS = `
.country-road { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.country-road svg { display: block; touch-action: none; cursor: pointer; }
.country-road .bg { fill: var(--cell-bg); }
.country-road .grid { stroke: var(--line); stroke-width: 1; }
.country-road .wall { stroke: var(--ink); stroke-linecap: square; }
.country-road .clue { fill: var(--ink); font-weight: 800; }
.country-road .clue.over { fill: var(--error); }
.country-road .okline { stroke: var(--accent-strong); stroke-linecap: round; }
.country-road .blank { fill: var(--ink-soft); opacity: .18; }
.country-road.solved .okline, .country-road.solved .blank { display: none; }
.country-road .err-room { fill: var(--error); opacity: .2; }
.country-road .hint-room { fill: var(--hint); opacity: .22; }
.country-road .pad { fill: var(--ink-soft); opacity: .5; }
.country-road .err-cell { fill: var(--error); opacity: .22; }
.country-road .edge { stroke: var(--ink); stroke-linecap: round; }
.country-road .edge.preview { stroke: var(--accent); }
.country-road .cross { stroke: var(--ink-soft); stroke-linecap: round; }
.country-road .cross.preview { stroke: var(--accent); }
.country-road .hint-edge { stroke: var(--hint); stroke-linecap: round; opacity: .55; }
.country-road .hint-cross { stroke: var(--hint); stroke-linecap: round; }
.country-road .hint-cell { fill: var(--hint); opacity: .4; }
.country-road .edge.enter, .country-road .cross.enter { animation: country-road-edge-in calc(.18s * var(--motion-scale, 1)) ease-out; }
@keyframes country-road-edge-in { from { opacity: 0; } }
.country-road.solved .wall { stroke: var(--accent-strong); }
.country-road.solved .edge { stroke: var(--accent-strong); }
.country-road.solved .cross { display: none; }
.country-road-note { margin: 0; min-height: 2.6em; max-width: 360px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--error); font-weight: 700; }
.country-road-tools { display: flex; gap: 8px; }
.country-road-tools button { min-width: 76px; min-height: 44px; padding-left: 10px; padding-right: 10px; }
.country-road-tools .tool-icon { display: inline-block; width: 16px; height: 3px; margin-right: 6px; vertical-align: 3px; background: currentColor; border-radius: 2px; }
`;

const TOOLS_HEIGHT = 54; // ツールの行と、その上の隙間
const NOTE_HEIGHT = 48; // 理由の一言（2行ぶん）と、その上の隙間
const MARGIN = 0.05; // 盤面のまわりの余白（マスの大きさを1として）
const WALL = 0.07; // 国の境の太さ（マスの大きさを1として）
const EDGE_REACH = 0.4; // 押した位置が、辺の真ん中からこれより近ければ、その辺を押したことにする（マスの大きさを1として）
const CELL_REACH = 0.25; // 「×」を選んでいるとき、押した位置がマスの真ん中から縦横ともこれより近ければ、マスを押したことにする
const CLUE_SIZE = 0.38;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('country-road', CSS);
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
    board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: w, height: h }));
    for (let c = 1; c < w; c++) board.append(svg('line', { class: 'grid', x1: c, y1: 0, x2: c, y2: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 1; r < h; r++) board.append(svg('line', { class: 'grid', x1: 0, y1: r, x2: w, y2: r, 'vector-effect': 'non-scaling-stroke' }));
    const center = (cell) => [(cell % w) + 0.5, Math.floor(cell / w) + 0.5];
    const edgeXY = (edge) => {
        const [a, b] = geo.edgeEnds[edge];
        return [...center(a), ...center(b)];
    };

    // 白マスの中心の点（線が通る目印）
    const padLayer = svg('g');
    for (let cell = 0; cell < geo.cellCount; cell++) {
        const [x, y] = center(cell);
        padLayer.append(svg('circle', { class: 'pad', cx: x, cy: y, r: 0.07 }));
    }
    // 国の境の太い線（外側も）
    const wallLayer = svg('g');
    const wall = (x1, y1, x2, y2) => wallLayer.append(svg('line', { class: 'wall', x1, y1, x2, y2, 'stroke-width': WALL }));
    for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
            const cell = r * w + c;
            if (c === 0) wall(0, r, 0, r + 1);
            if (r === 0) wall(c, 0, c + 1, 0);
            if (c === w - 1 || model.room[cell] !== model.room[cell + 1]) wall(c + 1, r, c + 1, r + 1);
            if (r === h - 1 || model.room[cell] !== model.room[cell + w]) wall(c, r + 1, c + 1, r + 1);
        }
    }
    // 数字：国のいちばん小さいマスの、左上の隅
    const clueNodes = new Map();
    const clueLayer = svg('g');
    const okLines = new Map(); // 通ったマスが数字ちょうどの国の、数字の下線
    for (let room = 0; room < model.roomCount; room++) {
        if (!model.clue[room]) continue;
        const cell = model.roomCells[room][0];
        const [x, y] = center(cell);
        const text = svg('text', { class: 'clue', x: x - 0.5 + 0.09, y: y - 0.5 + 0.25, 'font-size': CLUE_SIZE, 'text-anchor': 'start' });
        text.textContent = String(model.clue[room]);
        clueNodes.set(room, text);
        const width = text.textContent.length * CLUE_SIZE * 0.6;
        const ok = svg('line', { class: 'okline', x1: x - 0.5 + 0.1, x2: x - 0.5 + 0.08 + width, y1: y - 0.5 + 0.42, y2: y - 0.5 + 0.42, 'stroke-width': 0.045 });
        ok.style.display = 'none';
        okLines.set(room, ok);
        clueLayer.append(text, ok);
    }
    const blankLayer = svg('g'); // 4辺すべてに × を付けた（通らないと決めた）マス
    const errLayer = svg('g');
    const hintLayer = svg('g');
    const markLayer = svg('g');
    board.append(blankLayer, errLayer, hintLayer, wallLayer, padLayer, markLayer, clueLayer);

    const toolButton = (id, children) => el('button', { type: 'button', class: 'tool', 'aria-pressed': String(id === mode), 'data-tool': id }, children);
    const buttons = {
        line: toolButton('line', [el('span', { class: 'tool-icon' }), '線']),
        cross: toolButton('cross', ['×'])
    };
    const tools = el('div', { class: 'country-road-tools' }, Object.values(buttons));
    const note = el('p', { class: 'country-road-note', 'aria-live': 'polite' });
    const root = el('div', { class: 'country-road' }, readOnly ? [board, tools] : [board, note, tools]);
    container.replaceChildren(root);
    if (readOnly) tools.hidden = true;

    const setMode = (next) => {
        mode = next;
        for (const [id, button] of Object.entries(buttons)) button.setAttribute('aria-pressed', String(id === mode));
    };
    for (const [id, button] of Object.entries(buttons)) button.addEventListener('click', () => setMode(id));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const available = readOnly ? height : height - TOOLS_HEIGHT - NOTE_HEIGHT;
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

    const crossPath = (edge) => {
        const [x1, y1, x2, y2] = edgeXY(edge);
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        const d = 0.12;
        return `M${cx - d} ${cy - d}L${cx + d} ${cy + d}M${cx + d} ${cy - d}L${cx - d} ${cy + d}`;
    };

    const paint = () => {
        const shown = state.edges.slice();
        const preview = new Set();
        if (stroke?.edges.length) targets().forEach(edge => { shown[edge] = stroke.value; preview.add(edge); });
        const errors = decoration.errors ?? [];
        const errorCells = new Set(errors.filter(x => x.kind === 'vertex' || x.kind === 'loop' || x.kind === 'gap').map(x => x.index));
        const overRooms = new Set(errors.filter(x => x.kind === 'over' || x.kind === 'short').map(x => x.index));
        const badRooms = new Set([...overRooms, ...errors.filter(x => x.kind === 'room' || x.kind === 'again').map(x => x.index)]);
        note.textContent = errors.find(x => x.kind === 'reason')?.text ?? '';

        const marks = [];
        shown.forEach((value, edge) => {
            const [x1, y1, x2, y2] = edgeXY(edge);
            const entered = prevShown && value !== EMPTY && value !== prevShown[edge] && !preview.has(edge);
            const extra = preview.has(edge) ? ' preview' : entered ? ' enter' : '';
            if (value === LINE) marks.push(svg('line', { class: `edge${extra}`, x1, y1, x2, y2, 'stroke-width': 0.14 }));
            else if (value === CROSS) marks.push(svg('path', { class: `cross${extra}`, d: crossPath(edge), 'stroke-width': 0.055 }));
        });
        markLayer.replaceChildren(...marks);

        const blanks = geo.vertexEdges.flatMap((edges, cell) => (edges.every(edge => shown[edge] === CROSS) ? [cellRect(cell, 'blank')] : []));
        blankLayer.replaceChildren(...blanks);
        for (const [room, node] of okLines) {
            const visited = model.roomCells[room].filter(cell => geo.vertexEdges[cell].some(edge => shown[edge] === LINE)).length;
            node.style.display = visited === model.clue[room] ? '' : 'none';
        }

        errLayer.replaceChildren(...[...badRooms].flatMap(room => model.roomCells[room].map(cell => cellRect(cell, 'err-room'))), ...[...errorCells].map(cell => cellRect(cell, 'err-cell')));
        for (const [room, node] of clueNodes) node.classList.toggle('over', overRooms.has(room));

        hintLayer.replaceChildren(...(decoration.highlight ?? []).flatMap((item) => {
            if (item?.k === 'e' && item.i >= 0 && item.i < geo.edgeCount) {
                const [x1, y1, x2, y2] = edgeXY(item.i);
                return [svg('line', { class: 'hint-edge recommended', x1, y1, x2, y2, 'stroke-width': 0.34 })];
            }
            // 根拠の ×：盤にまだ印のない辺にだけ描く
            if (item?.k === 'x' && item.i >= 0 && item.i < geo.edgeCount) return shown[item.i] === EMPTY ? [svg('path', { class: 'hint-cross recommended', d: crossPath(item.i), 'stroke-width': 0.075 })] : [];
            if (item?.k === 'c' && item.i >= 0 && item.i < geo.cellCount) return [cellRect(item.i, 'hint-cell recommended', 0.04)];
            if (item?.k === 'r' && item.i >= 0 && item.i < model.roomCount) return model.roomCells[item.i].map(cell => cellRect(cell, 'hint-room recommended'));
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
            if (edge < 0) continue;
            const [x1, y1, x2, y2] = edgeXY(edge);
            const d = Math.hypot(x - (x1 + x2) / 2, y - (y1 + y2) / 2);
            if (d < bestDistance) {
                best = edge;
                bestDistance = d;
            }
        }
        return best;
    };
    const send = (edges, value) => onInput({ edges, value, v: GENERATOR_VERSION });
    // 「×」でマスの真ん中を押した：空いている辺にまとめて × を付ける。空きがなければ、そのマスの × を消す
    const tapCell = (cell) => {
        const edges = geo.vertexEdges[cell];
        const free = edges.filter(edge => state.edges[edge] === EMPTY);
        if (free.length) send(free, CROSS);
        else {
            const crosses = edges.filter(edge => state.edges[edge] === CROSS);
            if (crosses.length) send(crosses, EMPTY);
        }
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
            if (edge < 0 || stroke.edges.includes(edge)) break;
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
            send(edges, value);
            return;
        }
        if (!dragging) {
            const cell = cellAt(x, y);
            const [cx, cy] = center(cell);
            if (mode === 'cross' && Math.abs(x - cx) < CELL_REACH && Math.abs(y - cy) < CELL_REACH) tapCell(cell);
            else {
                const edge = edgeAt(x, y);
                if (edge >= 0) send([edge], state.edges[edge] === markValue() ? EMPTY : markValue());
            }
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
