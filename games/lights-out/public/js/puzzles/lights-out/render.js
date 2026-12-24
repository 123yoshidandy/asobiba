/**
 * ライツアウトの画面
 * ライトを押す（指を離したとき、押し始めと同じマスなら1手）。変わったライトは、裏返るように切り替わる
 * 押した回数が奇数のマスには、右上に小さな点を出す（点灯の丸と重ならない位置。白い点に濃い縁で、点灯・消灯のどちらでも形で分かる）
 * 3段階の盤は、弱い光（暗い黄色と小さい中心）と明るい光。点は押した回数の余り（1つか2つ）
 * 六角の盤は、六角形のマスを並べ、押した位置にいちばん近いマスを選ぶ
 * 盤の下に、手数と最少手数を出す。クリアしたら、手数と最少手数の比べを出す
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { lightsOf, minMoves, cellCount, hexCells, levelsOf } from './logic.js';

const CSS = `
.lights-out { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.lights-out .area { flex: none; display: flex; align-items: center; justify-content: center; }
.lights-out svg { display: block; touch-action: none; cursor: pointer; }
.lights-out .panel { fill: #222c47; stroke: #121a30; stroke-width: 2; }
.lights-out .lamp { fill: #3a4668; stroke: #121a30; stroke-width: 1.2; transition: fill .12s; transform-box: fill-box; transform-origin: center; }
.lights-out .lamp.on { fill: #ffd34d; stroke: #b98a12; }
.lights-out .glow { fill: #fff3b8; pointer-events: none; transition: opacity .12s; opacity: 0; transform-box: fill-box; transform-origin: center; }
.lights-out .glow.on { opacity: .75; }
.lights-out .lamp.dim { fill: #9a7f3c; stroke: #b98a12; }
.lights-out .glow.dim { opacity: .55; transform: scale(.55); }
.lights-out .dot { fill: #fff; stroke: #121a30; stroke-width: 1.5; pointer-events: none; opacity: 0; }
.lights-out .dot.on { opacity: 1; }
.lights-out .lamp.flip, .lights-out .glow.flip { animation: lights-out-flip .26s ease-out; }
@keyframes lights-out-flip { 0% { transform: scale(1, 1); } 45% { transform: scale(.12, 1); } 100% { transform: scale(1, 1); } }
.lights-out .mark { fill: transparent; pointer-events: none; }
.lights-out .mark.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.lights-out.solved .panel { stroke: var(--accent-strong); stroke-width: 4; }
.lights-out .count { flex: none; margin: 0; height: 24px; line-height: 24px; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; }
.lights-out .count b { color: var(--ink); font-size: 18px; }
.lights-out .count.solved { color: var(--accent-strong); font-weight: 700; }
@media (prefers-reduced-motion: reduce) {
    .lights-out .lamp, .lights-out .glow { transition: none; }
    .lights-out .lamp.flip, .lights-out .glow.flip { animation: none; }
}
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('lights-out', CSS);
    const n = puzzle.size;
    const least = minMoves(puzzle);
    let state = initial;
    let decoration = {};
    let down = -1;
    const hex = puzzle.shape === 'hex';
    const total = cellCount(puzzle);
    const levels = levelsOf(puzzle);
    // マスの中心と、盤の幅・高さ（1マスの横幅が 1）
    const rowStep = Math.sqrt(3) / 2;
    const centers = hex
        ? hexCells(n).cells.map(({ q, r }) => [n - 1 + q + r / 2 + 0.5, (r + n - 1) * rowStep + 1 / Math.sqrt(3)])
        : Array.from({ length: total }, (_, i) => [(i % n) + 0.5, Math.floor(i / n) + 0.5]);
    const boardW = hex ? 2 * n - 1 : n;
    const boardH = hex ? (2 * n - 2) * rowStep + 2 / Math.sqrt(3) : n;
    const hexPoints = ([cx, cy], radius) => Array.from({ length: 6 }, (_, k) => {
        const a = Math.PI / 180 * (60 * k - 90);
        return `${(cx + radius * Math.cos(a)).toFixed(3)},${(cy + radius * Math.sin(a)).toFixed(3)}`;
    }).join(' ');
    // 1マスの形（inset はすきま）
    const cellShape = (i, cls, inset, rx, extra = {}) => {
        const [cx, cy] = centers[i];
        return hex
            ? svg('polygon', { class: cls, points: hexPoints([cx, cy], (1 - inset * 2) / Math.sqrt(3)), ...extra })
            : svg('rect', { class: cls, x: cx - 0.5 + inset, y: cy - 0.5 + inset, width: 1 - inset * 2, height: 1 - inset * 2, rx, ...extra });
    };

    const root = el('div', { class: 'lights-out' });
    const area = el('div', { class: 'area' });
    const board = svg('svg', { viewBox: `0 0 ${boardW} ${boardH}`, role: 'img', 'aria-label': '盤面' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    area.append(board);
    root.append(area);
    if (!readOnly) root.append(count);
    container.replaceChildren(root);

    if (!hex) board.append(svg('rect', { class: 'panel', x: 0, y: 0, width: n, height: n, rx: 0.12, 'vector-effect': 'non-scaling-stroke' }));
    const lamps = [];
    const glows = [];
    const marks = [];
    const dots = [];
    for (let i = 0; i < total; i++) {
        const [cx, cy] = centers[i];
        if (hex) board.append(cellShape(i, 'panel', -0.01, 0, { 'vector-effect': 'non-scaling-stroke' }));
        const lamp = cellShape(i, 'lamp', 0.07, 0.16, { 'data-cell': i, 'vector-effect': 'non-scaling-stroke' });
        const glow = svg('circle', { class: 'glow', cx, cy, r: 0.17 });
        const mark = cellShape(i, 'mark', 0.05, 0.17, { 'vector-effect': 'non-scaling-stroke' });
        // 点の位置：四角は右上、六角は上寄り。3段階の盤は、2回目の点を左に足す
        const [dx, dy] = hex ? [0.17, -0.27] : [0.27, -0.27];
        const pair = Array.from({ length: levels - 1 }, (_, k) => svg('circle', { class: 'dot', cx: cx + dx - k * 0.19, cy: cy + dy, r: 0.08, 'vector-effect': 'non-scaling-stroke' }));
        board.append(lamp, glow, ...pair);
        dots.push(pair);
        lamps.push(lamp);
        glows.push(glow);
        marks.push(mark);
    }
    marks.forEach(mark => board.append(mark));

    const stopObserving = observeSize(container, ({ width, height }) => {
        // 盤の下の手数の表示（24px）とすきま（10px）を引いた残りに収める
        const room = readOnly ? height : height - 34;
        const cell = Math.floor(Math.min(width / boardW, room / boardH, 76));
        board.setAttribute('width', cell * boardW);
        board.setAttribute('height', cell * boardH);
    });

    let shown = lightsOf(puzzle, state.presses);
    const paint = (changed = []) => {
        const lights = lightsOf(puzzle, state.presses);
        lights.forEach((on, i) => {
            const dim = levels === 3 && on === 1;
            for (const node of [lamps[i], glows[i]]) {
                node.classList.toggle('on', Boolean(on) && !dim);
                node.classList.toggle('dim', dim);
            }
            dots[i].forEach((dot, k) => dot.classList.toggle('on', state.presses[i] > k));
        });
        // 変わったライトは、裏返る
        for (const i of changed) {
            for (const node of [lamps[i], glows[i]]) {
                node.classList.remove('flip');
                void node.getBoundingClientRect();
                node.classList.add('flip');
            }
        }
        shown = lights;
        const highlight = new Set(decoration.highlight ?? []);
        marks.forEach((mark, i) => mark.classList.toggle('recommended', highlight.has(i)));
        root.classList.toggle('solved', Boolean(decoration.solved));
        count.classList.toggle('solved', Boolean(decoration.solved));
        if (decoration.solved) {
            count.textContent = state.moves === least ? `クリア！ ${state.moves} 手（最少手数）` : `クリア！ ${state.moves} 手（最少は ${least} 手）`;
        } else {
            count.innerHTML = `手数 <b>${Number(state.moves) || 0}</b>　最少 ${least} 手`;
        }
    };

    const cellOf = (event) => {
        const rect = board.getBoundingClientRect();
        if (!hex) return cellAt(rect, n, n, event.clientX, event.clientY);
        const x = (event.clientX - rect.left) / rect.width * boardW;
        const y = (event.clientY - rect.top) / rect.height * boardH;
        return centers.findIndex(([cx, cy]) => Math.hypot(x - cx, y - cy) <= 0.55);
    };
    if (!readOnly) {
        board.addEventListener('pointerdown', (event) => {
            if (decoration.solved || event.button > 0) return;
            event.preventDefault();
            down = cellOf(event);
        });
        board.addEventListener('pointerup', (event) => {
            const cell = cellOf(event);
            const start = down;
            down = -1;
            if (decoration.solved || cell < 0 || cell !== start) return;
            onInput({ cell });
        });
        board.addEventListener('pointercancel', () => { down = -1; });
    }

    paint();
    return {
        update(next, options = {}) {
            const before = shown;
            state = next;
            decoration = options;
            const after = lightsOf(puzzle, state.presses);
            paint(after.flatMap((on, i) => (on !== before[i] ? [i] : [])));
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
