/**
 * 数字の道の画面
 * 数字のマスを押すと次に置く数が決まり、空きマスを押すか、数字からなぞって置く。◀▶で置く数を変える
 * つながった続きの数は、線で結ぶ。色だけで区別しない：はじめの数字は色つきの地と太字、まちがいは破線の枠と「！」、選んだマスは太い枠
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { distance, violations } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.trail { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.trail svg { display: block; touch-action: none; cursor: pointer; }
.trail .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1.2; }
.trail .cell.given { fill: var(--accent-soft); }
.trail .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.trail .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.4; }
.trail .link { stroke: var(--accent); stroke-width: 7; stroke-linecap: round; opacity: .32; pointer-events: none; }
.trail text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.trail .digit { fill: var(--accent-strong); font-weight: 600; }
.trail .digit.given { fill: var(--ink); font-weight: 800; }
.trail .digit.error { fill: var(--error); }
.trail .memo { fill: var(--ink-soft); }
.trail .end { fill: none; stroke: var(--ink); stroke-width: 1.6; pointer-events: none; }
.trail .err { fill: none; stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; pointer-events: none; }
.trail .bang { fill: var(--error); font-weight: 800; }
.trail-pad { display: flex; gap: 5px; align-items: stretch; justify-content: center; }
.trail-pad button { min-width: 44px; min-height: 44px; border-radius: 10px; padding: 0 10px; }
.trail-pad .step { border: 1.5px solid var(--line); background: var(--cell-bg); color: var(--ink); font-size: 18px; font-weight: 700; }
.trail-pad .current { min-width: 76px; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 11px; color: var(--ink-soft); line-height: 1.1; }
.trail-pad .current b { font-size: 22px; color: var(--accent-strong); font-variant-numeric: tabular-nums; }
.trail-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.trail-note.bad { color: var(--error); font-weight: 600; }
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('number-trail', CSS);
    const { size, givens } = puzzle;
    const n = size * size;
    const legend = `1 から ${n} まで、となり（斜めも）へ順につなぎます`;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let current = 0;      // 次に置く数
    let step = 1;         // 次に進む向き（+1 か -1）
    let memo = false;
    let warn = false;
    let drag = null;
    let lastHighlight = '';
    let prev = null;
    let wasSolved = false;

    const root = el('div', { class: 'trail' });
    const board = svg('svg', { viewBox: `-0.06 -0.06 ${size + 0.12} ${size + 0.12}`, role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'trail-note', 'aria-live': 'polite' }, [legend]);
    const down = el('button', { type: 'button', class: 'step', 'aria-label': '置く数を小さくする' }, ['◀']);
    const up = el('button', { type: 'button', class: 'step', 'aria-label': '置く数を大きくする' }, ['▶']);
    const currentText = el('b');
    const currentBox = el('div', { class: 'current', 'aria-live': 'polite' }, ['次に置く', currentText]);
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool' }, ['消す']);
    const pad = el('div', { class: 'trail-pad' }, [down, currentBox, up, memoButton, eraseButton]);
    root.append(board);
    if (!readOnly) root.append(pad, note);

    const rects = Array.from({ length: n }, (_, i) => svg('rect', {
        class: `cell${givens[i] ? ' given' : ''}`, x: (i % size) + 0.03, y: Math.floor(i / size) + 0.03, width: 0.94, height: 0.94, rx: 0.1,
        'vector-effect': 'non-scaling-stroke', 'data-cell': i
    }));
    const layer = svg('g', { 'pointer-events': 'none' });
    board.append(...rects, layer);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : 44 + 36 + 16;
        const px = Math.max(12, Math.min((width - 4) / (size + 0.12), (height - extra - 4) / (size + 0.12), 60));
        board.setAttribute('width', Math.floor(px * (size + 0.12)));
        board.setAttribute('height', Math.floor(px * (size + 0.12)));
        note.style.width = `${Math.min(width - 4, Math.max(px * size, 300))}px`;
    });

    const placed = (v) => state.values.includes(v);
    // v より先（向き dir）の、まだ置いていない数。なければ反対向き
    const missingFrom = (v, dir) => {
        for (const d of [dir, -dir]) {
            for (let k = v + d; k >= 1 && k <= n; k += d) if (!placed(k)) { step = d; return k; }
        }
        return 0;
    };

    const text = (cls, x, y, fontSize, content) => {
        const node = svg('text', { class: cls, x, y, 'font-size': fontSize });
        node.textContent = content;
        return node;
    };
    const center = (i) => [(i % size) + 0.5, Math.floor(i / size) + 0.5];

    const paint = () => {
        if (!current || placed(current)) current = missingFrom(current, step);
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const at = new Map();
        state.values.forEach((v, i) => { if (v) at.set(v, i); });
        const nodes = [];
        const fresh = [];
        for (const [v, a] of at) {
            const b = at.get(v + 1);
            if (b === undefined || distance(size, a, b) !== 1) continue;
            const [x1, y1] = center(a);
            const [x2, y2] = center(b);
            nodes.push(svg('line', { class: 'link', x1, y1, x2, y2, 'vector-effect': 'non-scaling-stroke' }));
        }
        for (let i = 0; i < n; i++) {
            const [x, y] = center(i);
            const v = state.values[i];
            const memos = state.notes?.[i] ?? [];
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${v ? `${givens[i] ? '最初の数字 ' : ''}${v}` : memos.length ? `メモ ${memos.join('・')}` : '空き'}`);
            if (v) {
                if (v === 1 || v === n) nodes.push(svg('circle', { class: 'end', cx: x, cy: y, r: 0.37, 'vector-effect': 'non-scaling-stroke' }));
                const digit = text(`digit${givens[i] ? ' given' : errors.has(i) ? ' error' : ''}`, x, y + 0.02, 0.48, String(v));
                nodes.push(digit);
                if (prev && prev[i] !== v) fresh.push(digit);
            } else {
                memos.forEach((m, k) => nodes.push(text('memo', x + (k % 2 ? 0.22 : -0.22), y + (k < 2 ? -0.2 : 0.22), 0.27, String(m))));
            }
            if (errors.has(i)) {
                nodes.push(svg('rect', { class: 'err', x: x - 0.43, y: y - 0.43, width: 0.86, height: 0.86, 'vector-effect': 'non-scaling-stroke' }));
                nodes.push(text('bang', x + 0.34, y - 0.3, 0.3, '！'));
            }
        }
        layer.replaceChildren(...nodes);
        fresh.forEach(node => Motion.popIn(node, { duration: 200 }));
        prev = state.values.slice();
        currentText.textContent = current ? String(current) : '-';
        const why = errors.size ? violations(size, state.values).reason : '';
        note.textContent = warn ? 'メモは1マスに4つまでです' : why ? `まちがい：${why}` : legend;
        note.classList.toggle('bad', !warn && Boolean(why));
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
    };

    // 数字のマスを選ぶ：次に置く数は、その続き（先が埋まっていれば手前）
    const pick = (cell) => {
        const v = state.values[cell];
        selected = cell;
        if (!v) return;
        if (v < n && !placed(v + 1)) { current = v + 1; step = 1; }
        else if (v > 1 && !placed(v - 1)) { current = v - 1; step = -1; }
        else current = missingFrom(v, 1);
    };
    const place = (cell) => {
        const value = current;
        if (!value) return;
        selected = cell;
        onInput({ type: 'set', cell, value });
    };
    const erase = (cell) => {
        if (cell < 0 || givens[cell]) return;
        const value = state.values[cell];
        if (value) current = value;
        onInput({ type: 'set', cell, value: 0 });
    };
    const cellOf = (event) => {
        const box = board.getBoundingClientRect();
        const unit = box.width / (size + 0.12);
        const inner = { left: box.left + 0.06 * unit, top: box.top + 0.06 * unit, width: unit * size, height: unit * size };
        const cell = cellAt(inner, size, size, event.clientX, event.clientY);
        if (cell < 0) return -1;
        // なぞるときは、マスの中ほどに入ったときだけ数える（斜めに進みやすいように）
        const fx = (event.clientX - inner.left) / unit - (cell % size) - 0.5;
        const fy = (event.clientY - inner.top) / unit - Math.floor(cell / size) - 0.5;
        return drag && fx * fx + fy * fy > 0.17 ? -1 : cell;
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || drag) return; // なぞっている間の2本目の指は数えない
        const cell = cellOf(event);
        if (cell < 0) return;
        event.preventDefault();
        warn = false;
        const v = state.values[cell];
        if (v) {
            const again = selected === cell && !givens[cell];
            pick(cell);
            drag = { id: event.pointerId, last: cell, moved: false, erase: again };
            board.setPointerCapture?.(event.pointerId);
        } else if (memo) {
            selected = cell;
            const notes = state.notes[cell];
            warn = notes.length >= 4 && !notes.includes(current);
            if (current && !warn) onInput({ type: 'note', cell, value: current });
        } else {
            place(cell);
            drag = { id: event.pointerId, last: cell, moved: false, erase: false };
            board.setPointerCapture?.(event.pointerId);
        }
        paint();
    });
    board.addEventListener('pointermove', (event) => {
        if (drag?.id !== event.pointerId || memo || decoration.solved) return;
        const cell = cellOf(event);
        if (cell < 0 || cell === drag.last || distance(size, cell, drag.last) !== 1) return;
        const v = state.values[cell];
        if (v) {
            if (Math.abs(v - state.values[drag.last]) !== 1) return;
            pick(cell);
        } else {
            if (!current || Math.abs(current - state.values[drag.last]) !== 1) return;
            place(cell);
        }
        drag = { id: event.pointerId, last: cell, moved: true, erase: false };
        paint();
    });
    board.addEventListener('pointerup', (event) => {
        if (drag?.id !== event.pointerId) return;
        if (drag.erase && !drag.moved) {
            erase(drag.last);
            paint();
        }
        drag = null;
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
        board.addEventListener(type, (event) => { if (drag?.id === event.pointerId) drag = null; });
    }

    const shift = (dir) => {
        for (let k = current + dir; k >= 1 && k <= n; k += dir) {
            if (!placed(k)) {
                current = k;
                step = dir;
                break;
            }
        }
        paint();
    };
    down.addEventListener('click', () => shift(-1));
    up.addEventListener('click', () => shift(1));
    eraseButton.addEventListener('click', () => {
        if (decoration.solved || selected < 0 || givens[selected]) return;
        if (state.values[selected]) erase(selected);
        else for (const value of state.notes[selected]) onInput({ type: 'note', cell: selected, value });
        paint();
    });
    memoButton.addEventListener('click', () => {
        memo = !memo;
        warn = false;
        memoButton.setAttribute('aria-pressed', String(memo));
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            warn = false;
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
