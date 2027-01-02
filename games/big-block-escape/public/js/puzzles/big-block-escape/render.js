/**
 * 箱入り娘の画面
 * 駒を指でなぞって動かす（指を離したところに近い、動ける場所へ）。駒を押して選び、行き先のマスを押しても動かせる
 * 大駒は星の印、ほかの駒は形で見分ける。盤の下の辺の切れ目が出口
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { WIDTH, HEIGHT, SHAPES, parseRows, playedState, reachable, cellsOf } from './logic.js';

const CSS = `
.bigblock { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.bigblock svg { flex: none; display: block; touch-action: none; cursor: pointer; }
.bigblock .frame { fill: #8a6238; }
.bigblock .floor { fill: #4a3420; }
.bigblock .exit { fill: var(--bg, #f4efe4); }
.bigblock .goal { fill: none; stroke: rgba(255, 255, 255, .45); stroke-width: .03; stroke-dasharray: .12 .08; }
.bigblock .piece { transition: transform .14s ease-out; }
.bigblock .piece.dragging { transition: none; }
.bigblock .body { stroke: #5e3c18; stroke-width: .035; }
.bigblock .B .body { fill: #b4322f; stroke: #5e1210; }
.bigblock .V .body, .bigblock .H .body { fill: #e6c48f; }
.bigblock .S .body { fill: #d9a866; }
.bigblock .grain { fill: none; stroke: rgba(94, 60, 24, .4); stroke-width: .04; stroke-linecap: round; pointer-events: none; }
.bigblock .star { fill: #f7e2a8; pointer-events: none; }
.bigblock .piece.selected .body { stroke: #111; stroke-width: .09; }
.bigblock .piece.recommended .body { stroke: var(--hint); stroke-width: .12; }
.bigblock .spot { fill: transparent; pointer-events: none; }
.bigblock .spot.open { fill: rgba(255, 255, 255, .25); }
.bigblock .spot.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: .06; }
.bigblock .count { flex: none; margin: 0; min-height: 24px; line-height: 24px; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.bigblock .count b { color: var(--ink); font-size: 18px; }
.bigblock.solved .count { color: var(--accent-strong); font-weight: 700; }
@media (prefers-reduced-motion: reduce) { .bigblock .piece { transition: none; } }
`;

const STAR = 'M0-.4L.11-.125.4-.1.18.09.25.38 0 .22-.25.38-.18.09-.4-.1-.11-.125z';
const VIEW_W = WIDTH + 0.4;
const VIEW_H = HEIGHT + 0.4;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('big-block-escape', CSS);
    const pieces = parseRows(puzzle.rows) ?? [];
    const types = pieces.map(p => p.type);
    let state = initial;
    let decoration = {};
    let selected = -1;
    let drag = null;

    const root = el('div', { class: 'bigblock' });
    const board = svg('svg', { viewBox: `-.2 -.2 ${VIEW_W} ${VIEW_H}`, role: 'img', 'aria-label': '駒の盤面' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    root.append(board);
    if (!readOnly) root.append(count);
    container.replaceChildren(root);

    board.append(svg('rect', { class: 'frame', x: -0.2, y: -0.2, width: VIEW_W, height: VIEW_H, rx: 0.18 }));
    board.append(svg('rect', { class: 'floor', x: 0, y: 0, width: WIDTH, height: HEIGHT }));
    board.append(svg('rect', { class: 'exit', x: 1, y: HEIGHT, width: 2, height: 0.2 }));
    board.append(svg('rect', { class: 'goal', x: 1.05, y: 3.05, width: 1.9, height: 1.9, rx: 0.1 }));
    const spots = Array.from({ length: WIDTH * HEIGHT }, (_, cell) => {
        const spot = svg('rect', { class: 'spot', x: (cell % WIDTH) + 0.08, y: Math.floor(cell / WIDTH) + 0.08, width: 0.84, height: 0.84, rx: 0.12 });
        board.append(spot);
        return spot;
    });

    const nodes = types.map((type) => {
        const { w, h } = SHAPES[type];
        const group = svg('g', { class: `piece ${type}` });
        group.append(svg('rect', { class: 'body', x: 0.04, y: 0.04, width: w - 0.08, height: h - 0.08, rx: 0.12 }));
        if (type === 'B') group.append(svg('path', { class: 'star', d: STAR, transform: 'translate(1 1) scale(1.4)' }));
        else if (type === 'V') group.append(svg('path', { class: 'grain', d: 'M.35.3V1.7M.65.3V1.7' }));
        else if (type === 'H') group.append(svg('path', { class: 'grain', d: 'M.3.35H1.7M.3.65H1.7' }));
        else group.append(svg('circle', { class: 'grain', cx: 0.5, cy: 0.5, r: 0.18 }));
        board.append(group);
        return group;
    });

    const current = () => playedState(puzzle, state) ?? { types, positions: pieces.map(p => p.at), count: 0 };
    const place = (i, x, y) => { nodes[i].style.transform = `translate(${x}px, ${y}px)`; };
    const placeAt = (i, at) => place(i, at % WIDTH, Math.floor(at / WIDTH));

    function paint() {
        const now = current();
        const highlight = new Set(decoration.highlight ?? []);
        const open = new Set();
        if (selected >= 0 && !decoration.solved) {
            reachable(types, now.positions, selected).forEach(to => cellsOf(types[selected], to).forEach(cell => open.add(cell)));
            cellsOf(types[selected], now.positions[selected]).forEach(cell => open.delete(cell));
        }
        types.forEach((type, i) => {
            placeAt(i, now.positions[i]);
            nodes[i].classList.toggle('selected', selected === i);
            nodes[i].classList.toggle('recommended', cellsOf(type, now.positions[i]).every(cell => highlight.has(cell)));
        });
        spots.forEach((spot, cell) => {
            spot.classList.toggle('open', open.has(cell));
            spot.classList.toggle('recommended', highlight.has(cell));
        });
        root.classList.toggle('solved', Boolean(decoration.solved));
        if (decoration.solved) count.textContent = `クリア！ 手数 ${now.count}`;
        else {
            count.innerHTML = `手数 <b>${Number(now.count) || 0}</b>　最短 ${Number(puzzle.best) || '-'}`;
            if (puzzle.name) count.append(`　${puzzle.name}`);
        }
    }

    const move = (piece, to) => {
        selected = -1;
        onInput({ piece, to });
    };

    const pointOf = (event) => {
        const rect = board.getBoundingClientRect();
        const unit = rect.width / VIEW_W;
        return { x: (event.clientX - rect.left) / unit - 0.2, y: (event.clientY - rect.top) / unit - 0.2 };
    };
    const xy = (at) => [at % WIDTH, Math.floor(at / WIDTH)];
    const distance = (at, x, y) => Math.hypot(xy(at)[0] - x, xy(at)[1] - y);

    if (!readOnly) {
        board.addEventListener('pointerdown', (event) => {
            if (event.button > 0 || decoration.solved || drag) return;   // 引いている間の2本目の指は数えない
            event.preventDefault();
            const point = pointOf(event);
            const col = Math.floor(point.x);
            const row = Math.floor(point.y);
            if (col < 0 || row < 0 || col >= WIDTH || row >= HEIGHT) return;
            const cell = row * WIDTH + col;
            const now = current();
            const piece = types.findIndex((type, i) => cellsOf(type, now.positions[i]).includes(cell));
            if (piece < 0) {
                // 選んだ駒を、押したマスに届く場所へ（いちばん近い場所）
                if (selected < 0) return;
                const [x, y] = xy(now.positions[selected]);
                const to = reachable(types, now.positions, selected)
                    .filter(at => cellsOf(types[selected], at).includes(cell))
                    .sort((a, b) => distance(a, x, y) - distance(b, x, y))[0];
                if (to !== undefined) move(selected, to);
                return;
            }
            drag = { id: event.pointerId, piece, start: point, from: now.positions[piece], targets: reachable(types, now.positions, piece), moved: false, dx: 0, dy: 0 };
            nodes[piece].classList.add('dragging');
            try { board.setPointerCapture(event.pointerId); } catch { /* 触れない環境では無視 */ }
        });
        board.addEventListener('pointermove', (event) => {
            if (drag?.id !== event.pointerId) return;
            const point = pointOf(event);
            const dx = point.x - drag.start.x;
            const dy = point.y - drag.start.y;
            if (Math.hypot(dx, dy) > 0.25) drag.moved = true;
            drag.dx = dx;
            drag.dy = dy;
            // 指の位置にいちばん近い、動ける場所に見せる
            const [x, y] = xy(drag.from);
            const best = [drag.from, ...drag.targets].sort((a, b) => distance(a, x + dx, y + dy) - distance(b, x + dx, y + dy))[0];
            drag.to = best;
            placeAt(drag.piece, best);
        });
        const release = (cancel) => {
            if (!drag) return;
            const { piece, from, to, moved } = drag;
            drag = null;
            nodes[piece].classList.remove('dragging');
            if (!cancel && to !== undefined && to !== from) move(piece, to);
            else {
                if (!cancel && !moved) selected = selected === piece ? -1 : piece;
                paint();
            }
        };
        board.addEventListener('pointerup', (event) => { if (drag?.id === event.pointerId) release(false); });
        for (const type of ['pointercancel', 'lostpointercapture']) {
            board.addEventListener(type, (event) => { if (drag?.id === event.pointerId) release(true); });
        }
    }

    const stopObserving = observeSize(container, ({ width, height }) => {
        const room = readOnly ? height : height - 32;
        const unit = Math.max(8, Math.min((width - 4) / VIEW_W, room / VIEW_H, 88));
        board.setAttribute('width', Math.floor(unit * VIEW_W));
        board.setAttribute('height', Math.floor(unit * VIEW_H));
    });

    paint();
    return {
        update(next, options = {}) {
            if (next !== state) { selected = -1; drag = null; nodes.forEach(node => node.classList.remove('dragging')); }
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
