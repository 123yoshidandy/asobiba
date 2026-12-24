/**
 * 磁石の向きの画面。マスを押すたびに ＋ → − → 磁石なし → 空き（同じ板のもう片方は自動）
 * 色だけで区別しない：＋は丸、−は角の四角と記号、磁石なしは ×、まちがいは破線の枠と「！」
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { violations, geometry } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.magnet { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.magnet svg { display: block; touch-action: manipulation; cursor: pointer; }
.magnet .cell { fill: var(--cell-bg); stroke: none; }
.magnet .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.4; }
.magnet .plate { fill: none; stroke: var(--ink); stroke-width: 2.2; pointer-events: none; }
.magnet .pole-plus { fill: #b4432f; }
.magnet .pole-minus { fill: #2f5f9e; }
.magnet .sign { fill: none; stroke: #fff; stroke-linecap: round; pointer-events: none; }
.magnet .none { fill: none; stroke: var(--ink-faint); stroke-width: 3; stroke-linecap: round; pointer-events: none; }
.magnet text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.magnet .clue { fill: var(--ink); font-weight: 700; }
.magnet .clue.done { fill: var(--ink-faint); }
.magnet .clue.over { fill: var(--error); text-decoration: underline; }
.magnet .head { fill: var(--ink-soft); font-weight: 800; }
.magnet .err { fill: none; stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; pointer-events: none; }
.magnet .bang { fill: var(--error); font-weight: 800; }
.magnet-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.magnet-note.bad { color: var(--error); font-weight: 600; }
`;

const NAMES = ['空き', 'プラス', 'マイナス', '磁石なし'];
const LEGEND = '上と左の数は＋、下と右の数は−の数';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('magnet-poles', CSS);
    const { width, height, pairs } = puzzle;
    const columns = width + 2;
    const rowsCount = height + 2;
    const { lines } = geometry(width, height);
    let state = initial;
    let decoration = {};
    let prev = null;
    let wasSolved = false;

    const root = el('div', { class: 'magnet' });
    const board = svg('svg', { viewBox: `-1 -1 ${columns} ${rowsCount}`, role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'magnet-note', 'aria-live': 'polite' }, [LEGEND]);
    root.append(board);
    if (!readOnly) root.append(note);
    const rects = Array.from({ length: width * height }, (_, i) => svg('rect', { class: 'cell', x: i % width, y: Math.floor(i / width), width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i }));
    const plates = [];
    for (let c = 0; c < width * height; c++) {
        const p = pairs[c];
        if (p < c) continue;
        plates.push(svg('rect', { class: 'plate', x: c % width + 0.05, y: Math.floor(c / width) + 0.05, width: (p === c + 1 ? 2 : 1) - 0.1, height: (p === c + 1 ? 1 : 2) - 0.1, rx: 0.18, 'vector-effect': 'non-scaling-stroke' }));
    }
    const layer = svg('g', { 'pointer-events': 'none' });
    board.append(...rects, ...plates, layer);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width: w, height: h }) => {
        const extra = readOnly ? 0 : 44;
        const px = Math.max(10, Math.min((w - 4) / columns, (h - extra - 4) / rowsCount, 56));
        board.setAttribute('width', Math.floor(px * columns));
        board.setAttribute('height', Math.floor(px * rowsCount));
        note.style.width = `${Math.min(w - 4, 340)}px`;
    });

    const text = (cls, x, y, fontSize, content) => {
        const node = svg('text', { class: cls, x, y, 'font-size': fontSize });
        node.textContent = content;
        return node;
    };

    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const nodes = [text('head', -0.5, -0.5, 0.62, '＋'), text('head', width + 0.5, height + 0.5, 0.62, '−')];
        const fresh = [];
        for (let i = 0; i < width * height; i++) {
            const x = i % width + 0.5;
            const y = Math.floor(i / width) + 0.5;
            const v = state.values[i];
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].setAttribute('aria-label', `${Math.floor(i / width) + 1}行${(i % width) + 1}列 ${NAMES[v]}`);
            if (v === 1 || v === 2) {
                const group = svg('g', {});
                group.append(v === 1 ? svg('circle', { class: 'pole-plus', cx: x, cy: y, r: 0.32 }) : svg('rect', { class: 'pole-minus', x: x - 0.3, y: y - 0.3, width: 0.6, height: 0.6, rx: 0.08 }));
                group.append(svg('path', { class: 'sign', d: v === 1 ? `M${x - 0.17} ${y}H${x + 0.17}M${x} ${y - 0.17}V${y + 0.17}` : `M${x - 0.17} ${y}H${x + 0.17}`, 'stroke-width': 0.09 }));
                nodes.push(group);
                if (prev && prev[i] !== v) fresh.push(group);
            } else if (v === 3) {
                nodes.push(svg('path', { class: 'none', d: `M${x - 0.18} ${y - 0.18}L${x + 0.18} ${y + 0.18}M${x + 0.18} ${y - 0.18}L${x - 0.18} ${y + 0.18}`, 'vector-effect': 'non-scaling-stroke' }));
            }
            if (errors.has(i)) {
                nodes.push(svg('rect', { class: 'err', x: x - 0.4, y: y - 0.4, width: 0.8, height: 0.8, 'vector-effect': 'non-scaling-stroke' }));
                nodes.push(text('bang', x + 0.33, y - 0.29, 0.3, '！'));
            }
        }
        for (const line of lines) {
            [1, 2].forEach((s) => {
                const k = puzzle[line.kind][line.index][s - 1];
                if (k < 0) return;
                const placed = line.cells.filter(c => state.values[c] === s).length;
                const at = s === 1 ? -0.5 : (line.kind === 'rows' ? width : height) + 0.5;
                const [x, y] = line.kind === 'rows' ? [at, line.index + 0.5] : [line.index + 0.5, at];
                const node = text(`clue${placed > k ? ' over' : placed === k ? ' done' : ''}`, x, y + 0.02, 0.58, String(k));
                node.setAttribute('aria-label', `${line.label}の${s === 1 ? 'プラス' : 'マイナス'} ${k}`);
                nodes.push(node);
            });
        }
        layer.replaceChildren(...nodes);
        fresh.forEach(node => Motion.popIn(node, { duration: 180 }));
        prev = state.values.slice();
        const why = errors.size ? violations(puzzle, state.values).reason : '';
        note.textContent = why ? `まちがい：${why}` : LEGEND;
        note.classList.toggle('bad', Boolean(why));
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
    };

    board.addEventListener('click', (event) => {
        if (readOnly || decoration.solved) return;
        const box = board.getBoundingClientRect();
        const unit = box.width / columns;
        const cell = cellAt({ left: box.left + unit, top: box.top + unit, width: unit * width, height: unit * height }, width, height, event.clientX, event.clientY);
        if (cell < 0) return;
        onInput({ type: 'set', cell, value: (state.values[cell] + 1) % 4 });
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
