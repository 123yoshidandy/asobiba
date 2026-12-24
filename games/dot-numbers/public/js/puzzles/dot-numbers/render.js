/**
 * 白丸と黒丸の画面。マスを選び、下の数字で入れる（メモ・消すあり）
 * 色だけで区別しない：白丸は中が抜けた輪、黒丸は塗った丸。最初の数字は地と太字、まちがいは破線の枠と「！」
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { violations, edges, WHITE_DOT } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.kropki { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; width: 100%; height: 100%; }
.kropki svg { display: block; touch-action: manipulation; cursor: pointer; }
.kropki .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1.2; }
.kropki .cell.given { fill: var(--accent-soft); }
.kropki .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.kropki .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.4; }
.kropki text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.kropki .digit { fill: var(--accent-strong); font-weight: 600; }
.kropki .digit.given { fill: var(--ink); font-weight: 800; }
.kropki .digit.error { fill: var(--error); }
.kropki .memo { fill: var(--ink-soft); }
.kropki .white { fill: #fff; stroke: #273042; stroke-width: 2; pointer-events: none; }
.kropki .black { fill: #273042; stroke: #273042; stroke-width: 2; pointer-events: none; }
.kropki .err { fill: none; stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; pointer-events: none; }
.kropki .bang { fill: var(--error); font-weight: 800; }
.kropki-pad { display: flex; gap: 6px; justify-content: center; }
.kropki-pad button { min-width: 44px; min-height: 44px; border-radius: 10px; padding: 0 10px; }
.kropki-pad .num { border: 1.5px solid var(--line); background: var(--cell-bg); color: var(--ink); font-size: 20px; font-weight: 700; }
.kropki-note { margin: 0; min-height: 1.3em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.kropki-note.bad { color: var(--error); font-weight: 600; }
`;

const LEGEND = '○は差が1、●は2倍。丸なしはどちらでもない';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('dot-numbers', CSS);
    const { size, givens } = puzzle;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let memo = false;
    let warn = '';      // 入れられない理由（次の操作で消す）
    let lastHighlight = '';
    let prev = null;
    let wasSolved = false;

    const root = el('div', { class: 'kropki' });
    const board = svg('svg', { viewBox: `-0.06 -0.06 ${size + 0.12} ${size + 0.12}`, role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'kropki-note', 'aria-live': 'polite' }, [LEGEND]);
    const numbers = Array.from({ length: size }, (_, i) => el('button', { type: 'button', class: 'num' }, [String(i + 1)]));
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool' }, ['消す']);
    root.append(board);
    if (!readOnly) root.append(el('div', { class: 'kropki-pad' }, numbers), el('div', { class: 'kropki-pad' }, [memoButton, eraseButton]), note);

    const rects = givens.map((v, i) => svg('rect', { class: `cell${v ? ' given' : ''}`, x: i % size, y: Math.floor(i / size), width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i }));
    const layer = svg('g', { 'pointer-events': 'none' });
    const dots = svg('g', { 'pointer-events': 'none' });
    for (const { a, b, dot } of edges(puzzle)) {
        if (!dot) continue;
        dots.append(svg('circle', { class: dot === WHITE_DOT ? 'white' : 'black', cx: (a % size + b % size) / 2 + 0.5, cy: (Math.floor(a / size) + Math.floor(b / size)) / 2 + 0.5, r: 0.12, 'vector-effect': 'non-scaling-stroke' }));
    }
    board.append(...rects, layer, dots);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : 44 * 2 + 18 + 18;
        const px = Math.max(10, Math.min((width - 4) / (size + 0.12), (height - extra - 4) / (size + 0.12), 66));
        board.setAttribute('width', Math.floor(px * (size + 0.12)));
        board.setAttribute('height', Math.floor(px * (size + 0.12)));
        note.style.width = `${Math.min(width - 4, 340)}px`;
    });

    const text = (cls, x, y, fontSize, content) => {
        const node = svg('text', { class: cls, x, y, 'font-size': fontSize });
        node.textContent = content;
        return node;
    };
    // 読み上げ：まわりの丸も言う
    const dotText = (i) => edges(puzzle).filter(e => e.dot && (e.a === i || e.b === i)).map(({ a, b, dot }) => {
        const other = a === i ? b : a;
        const side = other === i - 1 ? '左' : other === i + 1 ? '右' : other < i ? '上' : '下';
        return `${side}に${dot === WHITE_DOT ? '白丸' : '黒丸'}`;
    }).join(' ');

    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const nodes = [];
        const fresh = [];
        for (let i = 0; i < size * size; i++) {
            const x = i % size + 0.5;
            const y = Math.floor(i / size) + 0.5;
            const v = state.values[i];
            const memos = state.notes?.[i] ?? [];
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${v ? `${givens[i] ? '最初の数字 ' : ''}${v}` : memos.length ? `メモ ${memos.join('・')}` : '空き'} ${dotText(i)}`);
            if (v) {
                const digit = text(`digit${givens[i] ? ' given' : errors.has(i) ? ' error' : ''}`, x, y + 0.02, 0.52, String(v));
                nodes.push(digit);
                if (prev && prev[i] !== v) fresh.push(digit);
            } else {
                memos.forEach(m => nodes.push(text('memo', x + ((m - 1) % 3 - 1) * 0.24, y + (m > 3 ? 0.16 : -0.16), 0.24, String(m))));
            }
            if (errors.has(i)) {
                nodes.push(svg('rect', { class: 'err', x: x - 0.4, y: y - 0.4, width: 0.8, height: 0.8, 'vector-effect': 'non-scaling-stroke' }));
                nodes.push(text('bang', x + 0.29, y - 0.26, 0.31, '！'));
            }
        }
        layer.replaceChildren(...nodes);
        fresh.forEach(node => Motion.popIn(node, { duration: 180 }));
        prev = state.values.slice();
        const why = errors.size ? violations(puzzle, state.values).reason : '';
        note.textContent = warn || (why ? `まちがい：${why}` : LEGEND);
        note.classList.toggle('bad', !warn && Boolean(why));
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
    };

    board.addEventListener('click', (event) => {
        if (readOnly || decoration.solved) return;
        const box = board.getBoundingClientRect();
        const unit = box.width / (size + 0.12);
        const cell = cellAt({ left: box.left + 0.06 * unit, top: box.top + 0.06 * unit, width: unit * size, height: unit * size }, size, size, event.clientX, event.clientY);
        if (cell < 0) return;
        selected = cell;
        warn = '';
        paint();
    });
    // 数字を入れられないときは、理由を出す
    const usable = () => {
        if (decoration.solved) return false;
        warn = selected < 0 ? '先にマスを押して選びます' : givens[selected] ? 'はじめの数字は変えられません' : '';
        if (warn) paint();
        return !warn;
    };
    numbers.forEach((button, i) => button.addEventListener('click', () => {
        if (!usable()) return;
        const value = i + 1;
        if (memo && state.values[selected]) warn = '数字が入っています。消すとメモできます';
        else if (memo) onInput({ type: 'note', cell: selected, value });
        else onInput({ type: 'set', cell: selected, value: state.values[selected] === value ? 0 : value });
        paint();
    }));
    eraseButton.addEventListener('click', () => {
        if (!usable()) return;
        onInput({ type: 'set', cell: selected, value: 0 });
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
            const highlight = (options.highlight ?? []).join(',');
            if (highlight !== lastHighlight && options.highlight?.length) selected = options.highlight[0];
            lastHighlight = highlight;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
