/**
 * 車の出口あけの画面
 * 車を指でなぞって動かす。車を押して選び、動ける先のマスを押しても動かせる
 * 赤い車は星の印で見分ける（色だけに頼らない）。右のはしの切れ目が出口
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { SIZE, EXIT_ROW, playedState, reachable, carCells, startPositions } from './logic.js';

const CSS = `
.carpark { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.carpark svg { flex: none; display: block; touch-action: none; cursor: pointer; }
.carpark .ground { fill: #8a8f99; stroke: #4a4f59; stroke-width: .08; }
.carpark .line { stroke: rgba(255, 255, 255, .35); stroke-width: .03; }
.carpark .exit-gap { fill: #f2d15a; }
.carpark .exit-arrow { fill: none; stroke: #b02d24; stroke-width: .08; stroke-linecap: round; stroke-linejoin: round; }
.carpark .car { transition: transform .12s ease-out; }
.carpark .car.dragging { transition: none; }
.carpark .body { stroke: rgba(0, 0, 0, .55); stroke-width: .035; }
.carpark .window { fill: rgba(255, 255, 255, .55); pointer-events: none; }
.carpark .star { fill: #fff; stroke: rgba(0, 0, 0, .4); stroke-width: .02; pointer-events: none; }
.carpark .car.selected .body { stroke: #111; stroke-width: .09; }
.carpark .car.recommended .body { stroke: var(--hint); stroke-width: .12; }
.carpark .spot { fill: transparent; pointer-events: none; }
.carpark .spot.open { fill: rgba(255, 255, 255, .28); }
.carpark .spot.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: .06; }
.carpark .count { flex: none; margin: 0; min-height: 24px; line-height: 24px; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; }
.carpark .count b { color: var(--ink); font-size: 18px; }
.carpark.solved .count { color: var(--accent-strong); font-weight: 700; }
@media (prefers-reduced-motion: reduce) { .carpark .car { transition: none; } }
`;

const PAINTS = ['#3470c4', '#e3a81c', '#3f9a4d', '#8450b0', '#2ba7ad', '#e274a4', '#8a5a32', '#e8e2d4', '#2c3a70', '#9bb83a', '#e07b2c', '#5fa8e0', '#6d7480', '#c9a86a', '#2f6b4f'];
const STAR = 'M0-.26L.076-.08.27-.066.12.06.168.25 0 .146-.168.25-.12.06-.27-.066-.076-.08z';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('car-escape', CSS);
    const { cars } = puzzle;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let drag = null;

    const root = el('div', { class: 'carpark' });
    const board = svg('svg', { viewBox: `-.15 -.15 ${SIZE + 0.65} ${SIZE + 0.3}`, role: 'img', 'aria-label': '駐車場の盤面' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    root.append(board);
    if (!readOnly) root.append(count);
    container.replaceChildren(root);

    board.append(svg('rect', { class: 'ground', x: -0.1, y: -0.1, width: SIZE + 0.2, height: SIZE + 0.2, rx: 0.15 }));
    for (let i = 1; i < SIZE; i++) {
        board.append(svg('line', { class: 'line', x1: i, y1: 0, x2: i, y2: SIZE }));
        board.append(svg('line', { class: 'line', x1: 0, y1: i, x2: SIZE, y2: i }));
    }
    board.append(svg('rect', { class: 'exit-gap', x: SIZE, y: EXIT_ROW + 0.05, width: 0.14, height: 0.9 }));
    board.append(svg('path', { class: 'exit-arrow', d: `M${SIZE + 0.2} ${EXIT_ROW + 0.3}l.22 .2-.22 .2` }));
    const spots = Array.from({ length: SIZE * SIZE }, (_, cell) => {
        const spot = svg('rect', { class: 'spot', x: (cell % SIZE) + 0.08, y: Math.floor(cell / SIZE) + 0.08, width: 0.84, height: 0.84, rx: 0.14 });
        board.append(spot);
        return spot;
    });

    const nodes = cars.map(([, , len, v], i) => {
        const w = v ? 1 : len;
        const h = v ? len : 1;
        const group = svg('g', { class: 'car' });
        group.append(svg('rect', { class: 'body', x: 0.07, y: 0.07, width: w - 0.14, height: h - 0.14, rx: 0.26, fill: i === 0 ? '#d9453b' : PAINTS[(i - 1) % PAINTS.length] }));
        // 前後の窓
        if (v) {
            group.append(svg('rect', { class: 'window', x: 0.22, y: 0.24, width: 0.56, height: 0.2, rx: 0.08 }));
            group.append(svg('rect', { class: 'window', x: 0.22, y: h - 0.4, width: 0.56, height: 0.14, rx: 0.06 }));
        } else {
            group.append(svg('rect', { class: 'window', x: w - 0.44, y: 0.22, width: 0.2, height: 0.56, rx: 0.08 }));
            group.append(svg('rect', { class: 'window', x: 0.26, y: 0.22, width: 0.14, height: 0.56, rx: 0.06 }));
        }
        if (i === 0) group.append(svg('path', { class: 'star', d: STAR, transform: `translate(${w / 2 - 0.03} .5) scale(1.3)` }));
        board.append(group);
        return group;
    });

    const current = () => playedState(puzzle, state) ?? { positions: startPositions(cars), count: 0 };
    const place = (i, pos) => {
        const [r, c, , v] = cars[i];
        nodes[i].style.transform = v ? `translate(${c}px, ${pos}px)` : `translate(${pos}px, ${r}px)`;
    };

    function paint() {
        const now = current();
        const highlight = new Set(decoration.highlight ?? []);
        const open = new Set();
        if (selected >= 0 && !decoration.solved) {
            reachable(cars, now.positions, selected).forEach(to => carCells(cars[selected], to).forEach(cell => open.add(cell)));
            carCells(cars[selected], now.positions[selected]).forEach(cell => open.delete(cell));
        }
        cars.forEach((car, i) => {
            place(i, now.positions[i]);
            nodes[i].classList.toggle('selected', selected === i);
            nodes[i].classList.toggle('recommended', carCells(car, now.positions[i]).every(cell => highlight.has(cell)));
        });
        spots.forEach((spot, cell) => {
            spot.classList.toggle('open', open.has(cell));
            spot.classList.toggle('recommended', highlight.has(cell));
        });
        root.classList.toggle('solved', Boolean(decoration.solved));
        if (decoration.solved) count.textContent = `クリア！ 手数 ${now.count}`;
        else count.innerHTML = `手数 <b>${Number(now.count) || 0}</b>　最短 ${Number(puzzle.best) || '-'}`;
    }

    const move = (car, to) => {
        selected = -1;
        onInput({ car, to });
    };

    // 画面の座標を、盤のマスの座標にする
    const pointOf = (event) => {
        const rect = board.getBoundingClientRect();
        const unit = rect.width / (SIZE + 0.65);
        return { x: (event.clientX - rect.left) / unit - 0.15, y: (event.clientY - rect.top) / unit - 0.15 };
    };

    if (!readOnly) {
        board.addEventListener('pointerdown', (event) => {
            if (event.button > 0 || decoration.solved || drag) return; // 引いている間の2本目の指は数えない
            event.preventDefault();
            const point = pointOf(event);
            const col = Math.floor(point.x);
            const row = Math.floor(point.y);
            if (col < 0 || row < 0 || col >= SIZE || row >= SIZE) return;
            const cell = row * SIZE + col;
            const now = current();
            const car = cars.findIndex((c, i) => carCells(c, now.positions[i]).includes(cell));
            if (car < 0) {
                // 選んだ車を、押したマスに届く位置へ動かす（いちばん少なく動く位置）
                if (selected < 0) return;
                const from = now.positions[selected];
                const to = reachable(cars, now.positions, selected)
                    .filter(p => carCells(cars[selected], p).includes(cell))
                    .sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0];
                if (to !== undefined) move(selected, to);
                return;
            }
            const list = [now.positions[car], ...reachable(cars, now.positions, car)];
            drag = { id: event.pointerId, car, start: point, from: now.positions[car], low: Math.min(...list), high: Math.max(...list), pos: now.positions[car], moved: false };
            nodes[car].classList.add('dragging');
            try { board.setPointerCapture(event.pointerId); } catch { /* 触れない環境では無視 */ }
        });
        board.addEventListener('pointermove', (event) => {
            if (drag?.id !== event.pointerId) return;
            const point = pointOf(event);
            const delta = cars[drag.car][3] ? point.y - drag.start.y : point.x - drag.start.x;
            if (Math.abs(delta) > 0.2) drag.moved = true;
            drag.pos = Math.min(drag.high, Math.max(drag.low, drag.from + delta));
            place(drag.car, drag.pos);
        });
        const release = (event, cancel) => {
            if (drag?.id !== event.pointerId) return;
            const { car, from, pos, moved } = drag;
            drag = null;
            nodes[car].classList.remove('dragging');
            const to = Math.round(pos);
            if (!cancel && to !== from) move(car, to);
            else {
                if (!cancel && !moved) selected = selected === car ? -1 : car;
                paint();
            }
        };
        board.addEventListener('pointerup', (event) => release(event, false));
        board.addEventListener('pointercancel', (event) => release(event, true));
        board.addEventListener('lostpointercapture', (event) => release(event, true));
    }

    const stopObserving = observeSize(container, ({ width, height }) => {
        const room = readOnly ? height : height - 32;
        const unit = Math.max(8, Math.min((width - 4) / (SIZE + 0.65), room / (SIZE + 0.3), 80));
        board.setAttribute('width', Math.floor(unit * (SIZE + 0.65)));
        board.setAttribute('height', Math.floor(unit * (SIZE + 0.3)));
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
