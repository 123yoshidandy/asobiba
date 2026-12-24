/**
 * 水道管つなぎの画面
 * マスを押すと右に回る。水の通った管は青く塗り、水の通った管の漏れている口に、しずくの印を付ける
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { flow, masksOf } from './logic.js';

// 盤の下の一言の高さ
const NOTE_HEIGHT = 20;
const ENDS = { 1: [0, -0.5], 2: [0.5, 0], 4: [0, 0.5], 8: [-0.5, 0] };

const CSS = `
.pipes { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 100%; height: 100%; }
.pipes svg { display: block; touch-action: manipulation; cursor: pointer; }
.pipes .cell { fill: var(--cell-bg); stroke: var(--line); stroke-width: 1; }
.pipes .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.pipes .turn { transition: transform .15s; }
.pipes .outer { stroke: var(--ink); stroke-width: .3; }
.pipes .inner { stroke: #fff; stroke-width: .17; }
.pipes .wet .inner { stroke: #2b8fd0; }
.pipes .joint-edge { fill: var(--ink); }
.pipes .joint { fill: #fff; }
.pipes .wet .joint { fill: #2b8fd0; }
.pipes .cap { fill: #fff; stroke: var(--ink); stroke-width: .07; }
.pipes .wet .cap { fill: #2b8fd0; }
.pipes .tank { fill: #0a4d72; stroke: var(--ink); stroke-width: .05; }
.pipes .tank-text { fill: #fff; font-weight: 800; text-anchor: middle; dominant-baseline: central; }
.pipes .leak { fill: var(--error); stroke: #fff; stroke-width: .025; }
.pipes .note { flex: none; margin: 0; height: ${NOTE_HEIGHT}px; line-height: ${NOTE_HEIGHT}px; font-size: 13px; color: var(--ink-soft); white-space: nowrap; }
.pipes.solved .cell { stroke: var(--accent-strong); }
@media (prefers-reduced-motion: reduce) { .pipes .turn { transition: none; } }
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('water-pipes', CSS);
    const { width: w, height: h, source, tiles } = puzzle;
    let state = initial;
    const turns = initial.cells.slice(); // 回した回数の合計（逆に回って見えないように）

    const root = el('div', { class: 'pipes' });
    const board = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = readOnly ? null : el('p', { class: 'note', 'aria-live': 'polite' });
    if (note) root.append(note);
    container.replaceChildren(root);

    const center = (cell) => [(cell % w) + 0.5, Math.floor(cell / w) + 0.5];
    const cells = tiles.map((tile, i) => {
        const [x, y] = center(i);
        const back = svg('rect', { class: 'cell', x: x - 0.5, y: y - 0.5, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const turn = svg('g', { class: 'turn' });
        const arms = [1, 2, 4, 8].filter(bit => tile & bit);
        // 外側の線と中央の丸を先に、内側を重ねる
        const addArms = (kind) => arms.forEach(bit => turn.append(svg('line', { class: kind, x1: 0, y1: 0, x2: ENDS[bit][0], y2: ENDS[bit][1] })));
        addArms('outer');
        turn.append(svg('circle', { class: 'joint-edge', cx: 0, cy: 0, r: 0.15 }));
        addArms('inner');
        turn.append(svg('circle', { class: 'joint', cx: 0, cy: 0, r: 0.085 }));
        if (arms.length === 1) turn.append(svg('circle', { class: 'cap', cx: 0, cy: 0, r: 0.22 }));
        const pipe = svg('g', { transform: `translate(${x} ${y})` });
        pipe.append(turn);
        const group = svg('g', { 'data-cell': i });
        group.append(back, pipe);
        if (i === source) {
            group.append(svg('rect', { class: 'tank', x: x - 0.25, y: y - 0.25, width: 0.5, height: 0.5, rx: 0.08 }));
            const label = svg('text', { class: 'tank-text', x, y, 'font-size': 0.32 });
            label.textContent = '水';
            group.append(label);
        }
        board.append(group);
        return { back, turn, pipe };
    });
    const leakLayer = svg('g', { 'pointer-events': 'none' });
    board.append(leakLayer);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const cell = Math.floor(Math.min(width / w, (height - (readOnly ? 0 : NOTE_HEIGHT + 4)) / h, 72));
        board.setAttribute('width', cell * w);
        board.setAttribute('height', cell * h);
    });

    const paint = (decoration) => {
        const { wet, leaks } = flow(puzzle, masksOf(puzzle, state.cells));
        const lit = new Set(decoration.highlight ?? []);
        cells.forEach(({ back, turn, pipe }, i) => {
            turns[i] += (((state.cells[i] - turns[i]) % 4) + 4) % 4;
            turn.style.transform = `rotate(${turns[i] * 90}deg)`;
            pipe.classList.toggle('wet', wet[i]);
            back.classList.toggle('recommended', lit.has(i));
        });
        // しずくは、漏れている口の先に置く
        leakLayer.replaceChildren(...leaks.map(([cell, bit]) => {
            const [x, y] = center(cell);
            const [dx, dy] = ENDS[bit];
            return svg('path', { class: 'leak', d: 'M0 -.15C.04 -.08 .11 0 .11 .05a.11 .11 0 0 1-.22 0C-.11 0-.04-.08 0-.15z', transform: `translate(${x + dx * 0.76} ${y + dy * 0.76})` });
        }));
        if (note) {
            const dry = wet.filter(on => !on).length;
            note.textContent = leaks.length ? `漏れ ${leaks.length}か所・水の届かないマス ${dry}` : dry ? `水の届かないマス ${dry}` : '';
        }
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    let done = false;
    board.addEventListener('click', (event) => {
        const cell = event.target.closest('[data-cell]')?.getAttribute('data-cell');
        if (readOnly || done || cell === undefined || cell === null) return;
        onInput({ type: 'rotate', cell: Number(cell) });
    });

    paint({});
    return {
        update(next, options = {}) {
            state = next;
            done = Boolean(options.solved);
            paint(options);
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
