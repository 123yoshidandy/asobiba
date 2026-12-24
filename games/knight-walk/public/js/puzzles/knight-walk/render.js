/**
 * 騎士の散歩の画面
 * 数字のマスを押すと次に置く数が決まり、置ける先に小さな丸が出る。空きマスを押して置き、◀▶で置く数を変える
 * つながった続きの数は線で結ぶ。色だけで区別しない：はじめの数字は色つきの地と太字、置ける先は丸、まちがいは破線の枠と「！」
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { violations, geometry, isMove, dark } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.knight { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.knight svg { display: block; touch-action: none; cursor: pointer; }
.knight .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1.2; }
.knight .cell.shade { fill: var(--line); }
.knight .cell.given { fill: var(--accent-soft); }
.knight .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.knight .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.4; }
.knight .link { stroke: var(--accent); stroke-width: 7; stroke-linecap: round; opacity: .32; pointer-events: none; }
.knight text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.knight .digit { fill: var(--accent-strong); font-weight: 600; }
.knight .digit.given { fill: var(--ink); font-weight: 800; }
.knight .digit.error { fill: var(--error); }
.knight .memo { fill: var(--ink-soft); }
.knight .move { fill: var(--accent); pointer-events: none; }
.knight .end { fill: none; stroke: var(--ink); stroke-width: 1.6; pointer-events: none; }
.knight .err { fill: none; stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; pointer-events: none; }
.knight .bang { fill: var(--error); font-weight: 800; }
.knight-pad { display: flex; gap: 5px; align-items: stretch; justify-content: center; }
.knight-pad button { min-width: 44px; min-height: 44px; border-radius: 10px; padding: 0 10px; }
.knight-pad .step { border: 1.5px solid var(--line); background: var(--cell-bg); color: var(--ink); font-size: 18px; font-weight: 700; }
.knight-pad .current { min-width: 76px; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 11px; color: var(--ink-soft); line-height: 1.1; }
.knight-pad .current b { font-size: 22px; color: var(--accent-strong); font-variant-numeric: tabular-nums; }
.knight-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.knight-note.bad { color: var(--error); font-weight: 600; }
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('knight-walk', CSS);
    const { width, height, givens } = puzzle;
    const { cells, hole, near, count: n } = geometry(puzzle);
    const total = width * height;
    const legend = `1 から ${n} まで、騎士の動きで順につなぎます`;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let current = 0;      // 次に置く数
    let step = 1;         // 次に進む向き（+1 か -1）
    let memo = false;
    let warn = false;
    let lastHighlight = '';
    let prev = null;
    let wasSolved = false;

    const root = el('div', { class: 'knight' });
    const board = svg('svg', { viewBox: `-0.06 -0.06 ${width + 0.12} ${height + 0.12}`, role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'knight-note', 'aria-live': 'polite' }, [legend]);
    const down = el('button', { type: 'button', class: 'step', 'aria-label': '置く数を小さくする' }, ['◀']);
    const up = el('button', { type: 'button', class: 'step', 'aria-label': '置く数を大きくする' }, ['▶']);
    const currentText = el('b');
    const currentBox = el('div', { class: 'current', 'aria-live': 'polite' }, ['次に置く', currentText]);
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool' }, ['消す']);
    const pad = el('div', { class: 'knight-pad' }, [down, currentBox, up, memoButton, eraseButton]);
    root.append(board);
    if (!readOnly) root.append(pad, note);

    const rects = Array.from({ length: total }, (_, i) => svg('rect', {
        class: `cell${givens[i] ? ' given' : dark(puzzle, i) ? ' shade' : ''}`, x: (i % width) + 0.03, y: Math.floor(i / width) + 0.03, width: 0.94, height: 0.94, rx: 0.1,
        'vector-effect': 'non-scaling-stroke', 'data-cell': i
    }));
    const layer = svg('g', { 'pointer-events': 'none' });
    board.append(...rects.filter((_, i) => !hole.has(i)), layer);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width: w, height: h }) => {
        const extra = readOnly ? 0 : 44 + 36 + 16;
        const px = Math.max(10, Math.min((w - 4) / (width + 0.12), (h - extra - 4) / (height + 0.12), 60));
        board.setAttribute('width', Math.floor(px * (width + 0.12)));
        board.setAttribute('height', Math.floor(px * (height + 0.12)));
        note.style.width = `${Math.min(w - 4, Math.max(px * width, 300))}px`;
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
    const center = (i) => [(i % width) + 0.5, Math.floor(i / width) + 0.5];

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
            if (b === undefined || !isMove(puzzle, a, b)) continue;
            const [x1, y1] = center(a);
            const [x2, y2] = center(b);
            nodes.push(svg('line', { class: 'link', x1, y1, x2, y2, 'vector-effect': 'non-scaling-stroke' }));
        }
        for (const i of cells) {
            const [x, y] = center(i);
            const v = state.values[i];
            const memos = state.notes?.[i] ?? [];
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].setAttribute('aria-label', `${Math.floor(i / width) + 1}行${(i % width) + 1}列 ${v ? `${givens[i] ? '最初の数字 ' : ''}${v}` : memos.length ? `メモ ${memos.join('・')}` : '空き'}`);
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
        // 次に置く数が入れる空きマス（前後の数のマスから騎士の動きで届く所）
        const beside = [at.get(current - 1), at.get(current + 1)].filter(c => c !== undefined);
        if (!readOnly && !decoration.solved && current && beside.length) {
            for (const c of near[beside[0]]) {
                if (state.values[c] || !beside.every(b => near[b].includes(c))) continue;
                const [x, y] = center(c);
                nodes.push(svg('circle', { class: 'move', cx: x, cy: y + 0.3, r: 0.09 }));
                rects[c].setAttribute('aria-label', `${rects[c].getAttribute('aria-label')} ${current} を置ける`);
            }
        }
        layer.replaceChildren(...nodes);
        fresh.forEach(node => Motion.popIn(node, { duration: 200 }));
        prev = state.values.slice();
        currentText.textContent = current ? String(current) : '-';
        const why = errors.size ? violations(puzzle, state.values).reason : '';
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
    board.addEventListener('click', (event) => {
        if (readOnly || decoration.solved) return;
        const box = board.getBoundingClientRect();
        const unit = box.width / (width + 0.12);
        const cell = cellAt({ left: box.left + 0.06 * unit, top: box.top + 0.06 * unit, width: unit * width, height: unit * height }, width, height, event.clientX, event.clientY);
        if (cell < 0 || hole.has(cell)) return;
        warn = false;
        if (state.values[cell]) {
            if (selected === cell && !givens[cell]) erase(cell);
            else pick(cell);
        } else if (memo) {
            selected = cell;
            const notes = state.notes[cell];
            warn = notes.length >= 4 && !notes.includes(current);
            if (current && !warn) onInput({ type: 'note', cell, value: current });
        } else {
            place(cell);
        }
        paint();
    });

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
