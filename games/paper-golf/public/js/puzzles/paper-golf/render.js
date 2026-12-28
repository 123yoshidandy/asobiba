/**
 * ヘルゴルフの画面
 * 玉を押して選ぶと、打てる先に印が出る。印を押すと打つ。選んだ玉（か、その線の先）をもう一度押すと1打戻す
 */
import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { parse, moves, between, trace } from './logic.js';

const CSS = `
.golf { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; }
.golf svg { display: block; touch-action: manipulation; cursor: pointer; }
.golf .cell { fill: var(--cell-bg); stroke: var(--line); stroke-width: .03; }
.golf .cell.water { fill: #8cc4e8; }
.golf .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: .12; }
.golf .wave { fill: none; stroke: #20618f; stroke-width: .06; pointer-events: none; }
.golf .hole { fill: #2b2b2b; pointer-events: none; }
.golf .flag { fill: #c0392b; stroke: #2b2b2b; stroke-width: .04; pointer-events: none; }
.golf .track { fill: none; stroke: var(--accent); stroke-width: .13; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.golf .stop { fill: var(--accent); pointer-events: none; }
.golf .ball { fill: #fff; stroke: #333; stroke-width: .05; pointer-events: none; }
.golf .ball.selected { stroke: var(--accent); stroke-width: .12; }
.golf .ball.stuck { stroke: var(--error); stroke-width: .12; stroke-dasharray: .2 .1; }
.golf text { fill: #222; font-weight: 800; text-anchor: middle; pointer-events: none; }
.golf .to { fill: var(--accent); opacity: .5; pointer-events: none; }
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('paper-golf', CSS);
    const info = parse(puzzle);
    const { width, height } = info;
    let state = initial;
    let decoration = {};
    let selected = -1;
    const root = el('div', { class: 'golf' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${width + 0.1} ${height + 0.1}`, role: 'img', 'aria-label': '盤面' });
    const cx = (c) => (c % width) + 0.5;
    const cy = (c) => Math.floor(c / width) + 0.5;
    const rects = Array.from({ length: info.size }, (_, i) => svg('rect', { class: `cell${info.water[i] ? ' water' : ''}`, x: i % width, y: Math.floor(i / width), width: 1, height: 1, 'data-cell': i }));
    board.append(...rects);
    for (const c of puzzle.water) board.append(svg('path', { class: 'wave', d: `M${cx(c) - 0.3} ${cy(c)}q.15 -.18 .3 0t.3 0` }));
    for (const c of puzzle.holes) {
        board.append(svg('ellipse', { class: 'hole', cx: cx(c), cy: cy(c) + 0.18, rx: 0.3, ry: 0.15 }));
        board.append(svg('path', { class: 'flag', d: `M${cx(c)} ${cy(c) + 0.18}V${cy(c) - 0.34}l.28 .14l-.28 .14` }));
    }
    const layer = svg('g', { 'pointer-events': 'none' });
    board.append(layer);
    root.append(board);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width: w, height: h }) => {
        const px = Math.max(12, Math.min((w - 4) / (width + 0.1), (h - 4) / (height + 0.1), 60));
        board.setAttribute('width', Math.floor(px * (width + 0.1)));
        board.setAttribute('height', Math.floor(px * (height + 0.1)));
    });

    const endOf = (i) => state.paths[i].at(-1) ?? puzzle.balls[i].cell;

    const paint = () => {
        const used = trace(info, state) ?? [];
        const lit = new Set(decoration.highlight ?? []);
        rects.forEach((r, i) => r.classList.toggle('recommended', lit.has(i)));
        const nodes = [];
        puzzle.balls.forEach((ball, i) => {
            const path = state.paths[i];
            if (path.length) {
                nodes.push(svg('polyline', { class: 'track', points: [ball.cell, ...path].map(c => `${cx(c)},${cy(c)}`).join(' ') }));
                for (const c of path.slice(0, -1)) nodes.push(svg('circle', { class: 'stop', cx: cx(c), cy: cy(c), r: 0.11 }));
            }
        });
        puzzle.balls.forEach((ball, i) => {
            const at = endOf(i);
            const path = state.paths[i];
            const left = ball.strokes - path.length;
            const sunk = info.hole[at] && path.length > 0;
            const stuck = !sunk && !moves(info, i, path, used).length;
            nodes.push(svg('circle', { class: `ball${i === selected ? ' selected' : stuck ? ' stuck' : ''}`, cx: cx(at), cy: cy(at), r: sunk ? 0.24 : 0.34 }));
            if (!sunk) {
                const t = svg('text', { x: cx(at), y: cy(at), 'font-size': 0.44 });
                t.textContent = String(left);
                nodes.push(t);
            }
        });
        if (selected >= 0 && !readOnly && !decoration.solved) {
            for (const c of moves(info, selected, state.paths[selected], used)) nodes.push(svg('circle', { class: 'to', cx: cx(c), cy: cy(c), r: 0.2 }));
        }
        layer.replaceChildren(...nodes);
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0 || decoration.solved) return;
        const data = event.target.dataset?.cell;
        if (data === undefined) return;
        event.preventDefault();
        const cell = Number(data);
        const used = trace(info, state) ?? [];
        if (selected >= 0 && moves(info, selected, state.paths[selected], used).includes(cell)) {
            onInput({ type: 'go', ball: selected, cell });
            return;
        }
        // 玉の今の場所（と始めの場所）を押すと選ぶ。選んでいる玉の場所をもう一度押すと1打戻す
        let ball = puzzle.balls.findIndex((_, i) => endOf(i) === cell);
        if (ball < 0) ball = puzzle.balls.findIndex((b, i) => b.cell === cell || state.paths[i].some((end, k) => between(info, k ? state.paths[i][k - 1] : puzzle.balls[i].cell, end).includes(cell)));
        if (ball < 0) return;
        if (ball === selected && state.paths[ball].length) onInput({ type: 'back', ball, keep: state.paths[ball].length - 1 });
        selected = ball;
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            // ヒントが光らせた行き先の玉を選んでおく
            paint();
        },
        destroy() {
            stopObserving();
            container.replaceChildren();
        }
    };
}
