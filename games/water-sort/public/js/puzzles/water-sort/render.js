/**
 * 色水そろえの画面
 * びんを押して選び、移す先のびんを押す。色は、模様（形の印）でも見分けられる
 * びんは、入れ物の大きさに合わせて1段か2段に並べる
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { CAPACITY, playedState, pourCount, hasMove, topRun, hiddenCounts } from './logic.js';

const CSS = `
.water { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.water .rack { flex: none; display: flex; flex-direction: column; align-items: center; gap: 14px; }
.water .shelf { display: flex; justify-content: center; }
.water .tube { display: block; padding: 0; border: none; background: transparent; cursor: pointer; touch-action: manipulation; border-radius: 10px; }
.water .tube:disabled { cursor: default; opacity: 1; }
.water .tube svg { display: block; overflow: visible; transition: transform .12s ease-out; }
.water .tube.selected svg { transform: translateY(-10px); }
.water .tube.selected .glass { stroke: var(--accent-strong); stroke-width: 3.5; }
.water .tube.recommended { background: var(--hint-fill); outline: 3px solid var(--hint); }
.water .glass { fill: rgba(255, 255, 255, .6); stroke: #3b424d; stroke-width: 2; }
.water .mark { fill: #fff; stroke: rgba(0, 0, 0, .55); stroke-width: 1; }
.water .seg { stroke: rgba(0, 0, 0, .35); stroke-width: 1; }
.water .seg.unknown { fill: #c4c9d0; }
.water .ask { fill: #2b313b; font-size: 18px; font-weight: 700; text-anchor: middle; dominant-baseline: central; }
.water .full { fill: none; stroke: #2c5a18; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.water .count { flex: none; margin: 0; min-height: 24px; line-height: 24px; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; }
.water .count b { color: var(--ink); font-size: 18px; }
.water.solved .count { color: var(--accent-strong); font-weight: 700; }
@media (prefers-reduced-motion: reduce) { .water .tube svg { transition: none; } }
`;

// 色と、模様の形（中心 0,0、半径 7 くらい）
export const COLORS = [
    { name: '赤', fill: '#d9453b', mark: 'M0-7a7 7 0 1 0 .01 0z' },
    { name: '青', fill: '#3470c4', mark: 'M0-8L8 6H-8z' },
    { name: '黄', fill: '#e3a81c', mark: 'M-6-6H6V6H-6z' },
    { name: '緑', fill: '#3f9a4d', mark: 'M0-8L7 0 0 8-7 0z' },
    { name: '紫', fill: '#8450b0', mark: 'M-2.5-8H2.5V-2.5H8V2.5H2.5V8H-2.5V2.5H-8V-2.5H-2.5z' },
    { name: '茶', fill: '#8a5a32', mark: 'M0-8L2.4-2.6 8-2.2 3.7 1.6 5 7.4 0 4.3-5 7.4-3.7 1.6-8-2.2-2.4-2.6z' },
    { name: '桃', fill: '#e274a4', mark: 'M-8-2.5H8V2.5H-8z' },
    { name: '水', fill: '#2ba7ad', mark: 'M-2.5-8H2.5V8H-2.5z' },
    { name: '灰', fill: '#77808c', mark: 'M-7-4L-4-7 0-3 4-7 7-4 3 0 7 4 4 7 0 3-4 7-7 4-3 0z' },
    { name: '紺', fill: '#2c3a70', mark: 'M-8 6L0-6 8 6 4 6 0 0-4 6z' }
];

const VIEW_W = 44;
const UNIT = 30;
const VIEW_H = CAPACITY * UNIT + 16;

function drawTube(tube, hidden = 0) {
    const view = svg('svg', { viewBox: `0 0 ${VIEW_W} ${VIEW_H}` });
    view.append(svg('path', { class: 'glass', d: `M5 4V${VIEW_H - 19}a17 17 0 0 0 34 0V4` }));
    const bottom = VIEW_H - 4;
    [...tube].forEach((ch, i) => {
        const color = COLORS[ch.charCodeAt(0) - 97];
        const y = bottom - (i + 1) * UNIT;
        const d = i === 0
            ? `M7 ${y}H37V${bottom - 17}a15 15 0 0 1-30 0z`
            : `M7 ${y}H37V${y + UNIT}H7z`;
        const middle = y + UNIT / 2 - (i === 0 ? 2 : 0);
        if (i < hidden) {
            view.append(svg('path', { class: 'seg unknown', d }));
            const ask = svg('text', { class: 'ask', x: 22, y: middle });
            ask.textContent = '？';
            view.append(ask);
            return;
        }
        view.append(svg('path', { class: 'seg', d, fill: color.fill }));
        view.append(svg('path', { class: 'mark', d: color.mark, transform: `translate(22 ${middle})` }));
    });
    // そろったびんには、ふたの印
    if (tube.length === CAPACITY && topRun(tube) === CAPACITY) view.append(svg('path', { class: 'full', d: 'M14 4l5 5 11-11' }));
    return view;
}

const describeTube = (tube, i, hidden = 0) => `${i + 1}本目：${tube ? [...tube].map((ch, k) => (k < hidden ? '不明' : COLORS[ch.charCodeAt(0) - 97].name)).reverse().join('、') + '（上から）' : '空'}`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('water-sort', CSS);
    let state = initial;
    let decoration = {};
    let selected = -1;
    const total = puzzle.tubes.length;
    // 下の色が見えない問題：一度見えた色は、「待った」や「最初から」のあとも見せる
    let unseen = puzzle.variant === 'hidden' ? puzzle.tubes.map(() => CAPACITY) : null;

    const root = el('div', { class: 'water' });
    const rack = el('div', { class: 'rack' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    root.append(rack);
    if (!readOnly) root.append(count);
    container.replaceChildren(root);

    const buttons = puzzle.tubes.map((_, i) => {
        const button = el('button', { type: 'button', class: 'tube' });
        button.disabled = readOnly;
        button.addEventListener('click', () => press(i));
        return button;
    });

    function press(i) {
        const now = playedState(puzzle, state);
        if (!now || decoration.solved) return;
        if (selected >= 0 && selected !== i && pourCount(now.tubes, selected, i)) {
            const from = selected;
            selected = -1;
            onInput({ from, to: i });
            return;
        }
        selected = selected === i || !now.tubes[i] ? -1 : i;
        paint();
    }

    let layout = '';
    function arrange(width, height) {
        const room = readOnly ? height : height - 32;
        // 1段と2段のうち、びんが大きくなるほう（指で押す幅は 44px 以上）
        const options = [1, 2, 3].map(rows => {
            const perRow = Math.ceil(total / rows);
            const scale = Math.min((width - 8) / perRow / (VIEW_W + 8), (room - 14 * rows) / rows / VIEW_H, 1.6);
            return { perRow, scale };
        });
        const best = options.reduce((a, b) => (b.scale > a.scale + 0.01 ? b : a));
        const slot = Math.floor(Math.max(readOnly ? 8 : 44, (VIEW_W + 8) * best.scale));
        const w = Math.floor(VIEW_W * best.scale);
        const h = Math.floor(VIEW_H * best.scale);
        const next = `${best.perRow}:${slot}:${w}:${h}`;
        if (next === layout) return;
        layout = next;
        const shelves = [];
        for (let start = 0; start < total; start += best.perRow) shelves.push(el('div', { class: 'shelf' }, buttons.slice(start, start + best.perRow)));
        rack.replaceChildren(...shelves);
        buttons.forEach(button => {
            button.style.width = `${slot}px`;
            button.style.height = `${h}px`;
        });
        rack.dataset.w = w;
        rack.dataset.h = h;
        paint();
    }

    function paint() {
        const now = playedState(puzzle, state) ?? { tubes: puzzle.tubes, count: 0 };
        const highlight = new Set(decoration.highlight ?? []);
        if (selected >= 0 && !now.tubes[selected]) selected = -1;
        if (unseen) unseen = hiddenCounts(puzzle, state).map((count, i) => Math.min(count, unseen[i]));
        const hidden = (i) => (unseen && !decoration.solved ? unseen[i] : 0);
        buttons.forEach((button, i) => {
            const view = drawTube(now.tubes[i], hidden(i));
            view.setAttribute('width', rack.dataset.w ?? VIEW_W);
            view.setAttribute('height', rack.dataset.h ?? VIEW_H);
            view.style.margin = '0 auto';
            button.replaceChildren(view);
            button.setAttribute('aria-label', describeTube(now.tubes[i], i, hidden(i)));
            button.setAttribute('aria-pressed', String(selected === i));
            button.classList.toggle('selected', selected === i);
            button.classList.toggle('recommended', highlight.has(i));
        });
        root.classList.toggle('solved', Boolean(decoration.solved));
        if (decoration.solved) count.textContent = `クリア！ 手数 ${now.count}`;
        else if (!hasMove(now.tubes)) count.textContent = '移せません。「待った」で戻しましょう';
        else count.innerHTML = `手数 <b>${Number(now.count) || 0}</b>　最短 ${Number(puzzle.best) || '-'}`;
    }

    const stopObserving = observeSize(container, ({ width, height }) => arrange(width, height));
    if (!layout) arrange(320, 360);

    return {
        update(next, options = {}) {
            if (next !== state) selected = -1;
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
