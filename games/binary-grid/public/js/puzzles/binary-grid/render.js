/**
 * ゼロイチならべの画面
 * マスを押すたびに 0 → 1 → 空き。「メモ」のときは、小さな下書きの数字を切り替える
 * 色だけで区別しない：0 は丸い輪、1 は四角い札の上に数字を描く。はじめの数字のマスは色つきの地。まちがいは破線の枠と「！」
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { violations, digitOf } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.bg01 { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.bg01 svg { display: block; touch-action: manipulation; cursor: pointer; }
.bg01 .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1.2; }
.bg01 .cell.given { fill: var(--accent-soft); }
.bg01 .cell.selected { stroke: var(--accent); stroke-width: 3; }
.bg01 .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.4; }
.bg01 .zero { fill: none; stroke: var(--accent-strong); stroke-width: 2.4; }
.bg01 .one { fill: var(--ink); }
.bg01 text { text-anchor: middle; dominant-baseline: central; pointer-events: none; font-weight: 800; transform-box: fill-box; transform-origin: center; }
.bg01 .d0 { fill: var(--ink); }
.bg01 .d1 { fill: var(--cell-bg); }
.bg01 .chip { pointer-events: none; }
.bg01 .memo { fill: var(--ink-soft); font-weight: 700; }
.bg01 .err { fill: none; stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; pointer-events: none; }
.bg01 .bang { fill: var(--error); }
.bg01-tools { display: flex; gap: 8px; }
.bg01-tools button { min-width: 96px; min-height: 44px; }
.bg01-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.bg01-note.bad { color: var(--error); font-weight: 600; }
`;

const LEGEND = '0と1は同じ数・3つ続けない・同じ並びを作らない';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('binary-grid', CSS);
    const { size, givens } = puzzle;
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let memo = false;
    let warn = '';      // 入れられない理由（次の操作で消す）
    let prev = null;
    let wasSolved = false;

    const root = el('div', { class: 'bg01' });
    const board = svg('svg', { viewBox: `-0.06 -0.06 ${size + 0.12} ${size + 0.12}`, role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'bg01-note', 'aria-live': 'polite' }, [LEGEND]);
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false' }, ['メモ']);
    const tools = el('div', { class: 'bg01-tools' }, [memoButton]);
    root.append(board);
    if (!readOnly) root.append(tools, note);

    const rects = Array.from({ length: n }, (_, i) => svg('rect', {
        class: `cell${givens[i] ? ' given' : ''}`, x: (i % size) + 0.03, y: Math.floor(i / size) + 0.03, width: 0.94, height: 0.94, rx: 0.1,
        'vector-effect': 'non-scaling-stroke', 'data-cell': i
    }));
    const layer = svg('g', { 'pointer-events': 'none' });
    board.append(...rects, layer);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : 44 + 36 + 16;
        const px = Math.max(12, Math.min((width - 4) / (size + 0.12), (height - extra - 4) / (size + 0.12), 58));
        board.setAttribute('width', Math.floor(px * (size + 0.12)));
        board.setAttribute('height', Math.floor(px * (size + 0.12)));
        note.style.width = `${Math.min(width - 4, Math.max(px * size, 300))}px`;
    });

    const text = (cls, x, y, fontSize, content) => {
        const node = svg('text', { class: cls, x, y, 'font-size': fontSize });
        node.textContent = content;
        return node;
    };

    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const nodes = [];
        const fresh = [];
        for (let i = 0; i < n; i++) {
            const x = (i % size) + 0.5;
            const y = Math.floor(i / size) + 0.5;
            const v = state.values[i];
            const memoValue = state.notes?.[i];
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${v ? `${givens[i] ? '最初の数字 ' : ''}${digitOf(v)}` : memoValue ? `メモ ${digitOf(memoValue)}` : '空き'}`);
            if (v) {
                const chip = svg('g', { class: 'chip' });
                chip.append(v === 1
                    ? svg('circle', { class: 'zero', cx: x, cy: y, r: 0.34, 'vector-effect': 'non-scaling-stroke' })
                    : svg('rect', { class: 'one', x: x - 0.32, y: y - 0.32, width: 0.64, height: 0.64, rx: 0.08 }));
                chip.append(text(v === 1 ? 'd0' : 'd1', x, y + 0.02, 0.46, digitOf(v)));
                nodes.push(chip);
                if (prev && prev[i] !== v) fresh.push(chip);
            } else if (memoValue) {
                nodes.push(text('memo', x - 0.2, y - 0.18, 0.32, digitOf(memoValue)));
            }
            if (errors.has(i)) {
                nodes.push(svg('rect', { class: 'err', x: x - 0.43, y: y - 0.43, width: 0.86, height: 0.86, 'vector-effect': 'non-scaling-stroke' }));
                nodes.push(text('bang', x + 0.34, y - 0.3, 0.3, '！'));
            }
        }
        layer.replaceChildren(...nodes);
        fresh.forEach(node => Motion.popIn(node, { duration: 200 }));
        prev = state.values.slice();
        const why = errors.size ? violations(size, state.values).reason : '';
        note.textContent = warn || (why ? `まちがい：${why}` : LEGEND);
        note.classList.toggle('bad', !warn && Boolean(why));
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || event.target.dataset?.cell === undefined) return;
        event.preventDefault();
        const cell = Number(event.target.dataset.cell);
        if (givens[cell]) return;
        selected = cell;
        warn = '';
        if (!memo) onInput({ type: 'set', cell, value: (state.values[cell] + 1) % 3 });
        else if (!state.values[cell]) onInput({ type: 'note', cell, value: ((state.notes[cell] ?? 0) + 1) % 3 });
        else warn = '数字が入っています。消すとメモできます';
        paint();
    });
    memoButton.addEventListener('click', () => {
        memo = !memo;
        warn = '';
        memoButton.setAttribute('aria-pressed', String(memo));
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            warn = '';
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
