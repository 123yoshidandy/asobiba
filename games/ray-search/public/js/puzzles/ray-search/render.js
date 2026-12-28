/**
 * ブラックボックスの画面：盤のまわりに端のボタン、下に答え合わせ
 * 色だけで区別しない：吸収は「吸」、反射は「返」、出た光線は入り口と出口に同じ番号。玉の印は ●、ないと思う印は ×
 */

import { injectStyle, el, observeSize } from '../common/dom.js';
import { HIT, BACK, portName, cellName, resultText } from './shared.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.rs01 { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; overflow: hidden; }
.rs01-grid { display: grid; gap: 1px; }
.rs01-grid button { box-sizing: border-box; width: var(--cell); height: var(--cell); min-width: 0; min-height: 0; margin: 0; padding: 0; display: flex; align-items: center; justify-content: center; font: 800 calc(var(--cell) * .5)/1 inherit; touch-action: manipulation; box-shadow: none; }
.rs01-cell { border: 1px solid var(--ink-faint); border-radius: 4px; background: var(--cell-bg); color: var(--ink); }
.rs01-cell.ball { color: var(--accent-strong); font-size: calc(var(--cell) * .8) !important; }
.rs01-cell.none { color: var(--ink-soft); }
.rs01-port { border: 1.500px solid var(--line); border-radius: 50%; background: var(--panel); color: var(--ink-soft); }
.rs01-port.known { border-color: var(--ink); background: var(--accent-soft); color: var(--ink); }
.rs01-port.hit { background: var(--ink); color: var(--cell-bg); border-radius: 6px; }
.rs01-port.back { border-style: dashed; }
.rs01-grid button.recommended { border: 3px solid var(--hint); background: var(--hint-fill); color: var(--ink); }
.rs01-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 10px; font-size: 13px; }
.rs01-side { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; }
.rs01.wide { flex-direction: row; gap: 16px; }
.rs01.wide .rs01-side { width: 170px; }
.rs01-say { width: 100%; margin: 0; min-height: 18px; text-align: center; font-size: 13px; color: var(--ink-soft); }
.actions .action:not(#hint):not(#reset) { display: none; }
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('ray-search', CSS);
    const n = puzzle.size;
    let state = initial;
    let decoration = {};
    let wasSolved = false;

    const root = el('div', { class: 'rs01' });
    const grid = el('div', { class: 'rs01-grid', role: 'group', 'aria-label': `${n}かける${n}の盤と、光線を打つ端` });
    grid.style.gridTemplateColumns = `repeat(${n + 2}, var(--cell))`;
    const cells = [];
    const ports = [];
    const place = (node, row, column) => {
        node.style.gridRow = String(row);
        node.style.gridColumn = String(column);
        grid.append(node);
        return node;
    };
    for (let port = 0; port < n * 4; port++) {
        const side = Math.floor(port / n);
        const i = port % n;
        const [row, column] = [[1, i + 2], [i + 2, n + 2], [n + 2, i + 2], [i + 2, 1]][side];
        const button = el('button', { type: 'button', class: 'rs01-port' });
        button.addEventListener('click', () => { if (!state.done) onInput({ type: 'fire', port }); });
        ports.push(place(button, row, column));
    }
    for (let cell = 0; cell < n * n; cell++) {
        const button = el('button', { type: 'button', class: 'rs01-cell' });
        // 空き → ● → × → 空き
        button.addEventListener('click', () => { if (!state.done) onInput({ type: 'mark', cell, value: (state.marks[cell] + 1) % 3 }); });
        cells.push(place(button, Math.floor(cell / n) + 2, (cell % n) + 2));
    }
    const say = el('p', { class: 'rs01-say', 'aria-live': 'polite' });
    const count = el('span');
    const answer = el('button', { type: 'button', class: 'tool' }, ['答え合わせ']);
    answer.addEventListener('click', () => onInput({ type: 'answer' }));
    const bar = el('div', { class: 'rs01-bar' }, [count, answer]);
    if (readOnly) root.append(grid);
    else root.append(grid, el('div', { class: 'rs01-side' }, [bar, say]));
    container.replaceChildren(root);

    // 打った光線は取り消せないので、遊んでいる間は「最初から」を隠す（解いたあとの「もう1問」や「結果」は出す）
    const reset = readOnly ? null : document.getElementById('reset');
    const hideReset = () => { reset.hidden = reset.textContent === '最初から'; };
    const watcher = reset ? new MutationObserver(hideReset) : null;
    if (reset) {
        hideReset();
        watcher.observe(reset, { childList: true, characterData: true, subtree: true });
    }

    const stopObserving = observeSize(container, ({ width, height }) => {
        // 横長のときは、答え合わせと結果を盤の右に置く。幅は、盤の欄の左右の余白（10px ずつ）も引く
        const wide = !readOnly && width > height * 1.5;
        root.classList.toggle('wide', wide);
        const usedWidth = readOnly ? 8 : wide ? 214 : 24;
        const usedHeight = readOnly || wide ? 8 : 66;
        const size = Math.floor(Math.min((width - usedWidth) / (n + 2) - 1, (height - usedHeight) / (n + 2) - 1, 42));
        root.style.setProperty('--cell', `${Math.max(readOnly ? 8 : 22, size)}px`);
    });

    const paint = () => {
        const lit = new Set(decoration.highlight ?? []);
        // 出た光線には、打った順の番号を付ける（入り口と出口で同じ）
        const labels = new Map();
        let pair = 0;
        for (const port of state.fired) {
            const end = puzzle.ends[port];
            if (end === HIT) labels.set(port, ['吸', 'hit']);
            else if (end === BACK) labels.set(port, ['返', 'back']);
            else {
                pair++;
                labels.set(port, [String(pair), 'out']);
                labels.set(end, [String(pair), 'out']);
            }
        }
        ports.forEach((button, port) => {
            const [text, kind] = labels.get(port) ?? ['', ''];
            button.className = `rs01-port${kind ? ` known ${kind}` : ''}${lit.has(1000 + port) ? ' recommended' : ''}`;
            button.textContent = text || (readOnly ? '' : ['▾', '◂', '▴', '▸'][Math.floor(port / n)]);
            const end = puzzle.ends[port];
            const told = kind === 'out' ? `${text}番の光線。${state.fired.includes(port) ? resultText(puzzle, port) : `${portName(n, end)}とつながる`}` : kind === 'hit' ? '吸収' : kind === 'back' ? '反射' : 'まだ打っていない';
            button.setAttribute('aria-label', `${portName(n, port)}の端：${told}`);
        });
        cells.forEach((button, cell) => {
            const value = state.marks[cell];
            button.className = `rs01-cell${value === 1 ? ' ball' : value === 2 ? ' none' : ''}${lit.has(cell) ? ' recommended' : ''}`;
            button.textContent = value === 1 ? '●' : value === 2 ? '×' : '';
            button.setAttribute('aria-label', `${cellName(n, cell)}：${value === 1 ? '玉の印' : value === 2 ? 'ないと思う' : '空き'}`);
        });
        const balls = state.marks.filter(v => v === 1).length;
        count.textContent = `玉 ${balls}/${puzzle.balls}・光線 ${state.fired.length}${state.wrong.length ? `・外れ ${state.wrong.length}` : ''}`;
        answer.disabled = state.done || balls !== puzzle.balls;
        const last = state.fired.at(-1);
        const missed = !state.done && state.wrong.includes(state.marks.map((v, i) => (v === 1 ? i : -1)).filter(i => i >= 0).join(','));
        say.textContent = state.done ? '当たりです' : missed ? 'その置き方は外れです' : last === undefined ? '端を押すと光線を打ちます' : `${portName(n, last)}：${resultText(puzzle, last)}`;
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(grid, { duration: 380, scale: 1.04 });
        wasSolved = solvedNow;
    };

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            paint();
        },
        destroy() {
            stopObserving();
            watcher?.disconnect();
            if (reset) reset.hidden = false;
            root.remove();
        }
    };
}
