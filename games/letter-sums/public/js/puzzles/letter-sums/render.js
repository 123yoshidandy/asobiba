/**
 * 覆面算の画面：上に筆算、下に「文字 × 数字」の候補の表
 * 色だけで区別しない：消した候補は ✕、決めた数字は丸で囲む、ほかの文字が使った数字は ・、まちがいは破線の枠と「！」
 */

import { injectStyle, el, observeSize } from '../common/dom.js';
import { bit } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.ls01 { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; overflow: hidden; }
.ls01-sum { display: grid; gap: 1px 2px; justify-content: center; font-weight: 800; }
.ls01-ch { display: flex; align-items: baseline; justify-content: center; width: var(--sum); height: var(--sum); line-height: var(--sum); font-size: calc(var(--sum) * .72); white-space: nowrap; }
.ls01-ch small { font-size: calc(var(--sum) * .46); min-width: .7em; color: var(--accent-strong); }
.ls01-ch.bad { outline: 2px dashed var(--error); outline-offset: -2px; }
.ls01-op { font-size: calc(var(--sum) * .6); }
.ls01-line { grid-column: 1 / -1; height: 3px; background: var(--ink); border-radius: 2px; }
.ls01-table { display: grid; grid-template-columns: var(--cell) repeat(10, var(--cell)); gap: 1px; }
.ls01-table .h { font-size: 12px; text-align: center; color: var(--ink-soft); line-height: 16px; }
.ls01-table .name { display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: calc(var(--cell) * .62); white-space: nowrap; }
.ls01-table .name.bad { outline: 2px dashed var(--error); outline-offset: -2px; color: var(--error); font-size: calc(var(--cell) * .5); }
.ls01-table button { box-sizing: border-box; width: var(--cell); height: var(--cell); padding: 0; margin: 0; min-width: 0; min-height: 0; border: 1px solid var(--ink-faint); border-radius: 5px; background: var(--cell-bg); color: var(--ink-faint); font: 700 calc(var(--cell) * .46)/1 inherit; display: flex; align-items: center; justify-content: center; touch-action: manipulation; box-shadow: none; }
.ls01-table button.out { color: var(--ink-soft); background: transparent; }
.ls01-table button.on { color: var(--cell-bg); background: var(--accent); border-radius: 50%; border: 2px solid var(--ink); font-size: calc(var(--cell) * .6); }
.ls01-table button.given { background: var(--ink-soft); border-radius: 50%; }
.ls01-table button.recommended { border: 3px solid var(--hint); background: var(--hint-fill); color: var(--ink); }
/* 低い横画面：筆算の右に表を置き、マスは押せる大きさにして、表だけを縦に送る（数字の見出しは残す） */
.ls01.side { flex-direction: row; gap: 14px; }
.ls01.side .ls01-table { max-height: 100%; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; align-content: start; }
.ls01.side .ls01-table .h { position: sticky; top: 0; z-index: 1; background: var(--paper); }
.ls01.side .ls01-table button { touch-action: pan-y; scroll-margin-top: 20px; }
`;

const SIDE_CELL = 30;   // 低い横画面の表のマス（px）

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('letter-sums', CSS);
    const { glyphs, words, givens } = puzzle;
    let state = initial;
    let decoration = {};
    let wasSolved = false;

    const width = Math.max(...words.map(w => [...w].length));
    const root = el('div', { class: 'ls01' });
    const sum = el('div', { class: 'ls01-sum', role: 'img' });
    sum.style.gridTemplateColumns = `repeat(${width + 1}, var(--sum))`;
    const digitNodes = [];
    words.forEach((word, row) => {
        if (row === words.length - 1) sum.append(el('div', { class: 'ls01-line' }));
        const chars = [...word];
        sum.append(el('div', { class: 'ls01-ch ls01-op' }, [row === words.length - 2 ? '＋' : '']));
        for (let c = 0; c < width; c++) {
            const glyph = chars[c - (width - chars.length)];
            const small = el('small');
            const node = el('div', { class: 'ls01-ch' }, glyph ? [glyph, small] : []);
            if (glyph) digitNodes.push({ node, small, letter: glyphs.indexOf(glyph) });
            sum.append(node);
        }
    });
    root.append(sum);

    const names = [];
    const buttons = [];
    if (!readOnly) {
        const table = el('div', { class: 'ls01-table' });
        table.append(el('span', { class: 'h' }), ...Array.from({ length: 10 }, (_, d) => el('span', { class: 'h' }, [String(d)])));
        glyphs.forEach((glyph, letter) => {
            const name = el('span', { class: 'name' }, [glyph]);
            names.push(name);
            table.append(name);
            for (let digit = 0; digit < 10; digit++) {
                const button = el('button', { type: 'button' });
                button.addEventListener('click', () => press(letter, digit));
                buttons.push(button);
                table.append(button);
            }
        });
        root.append(table);
    }
    container.replaceChildren(root);

    // 空き → ✕ → ○ → 空き
    function press(letter, digit) {
        if (decoration.solved || givens[letter] >= 0) return;
        if (state.values[letter] === digit) onInput({ type: 'set', letter, value: -1 });
        else if (state.elim[letter] & bit(digit)) onInput({ type: 'set', letter, value: digit });
        else onInput({ type: 'elim', letter, mask: bit(digit), on: true });
    }

    const stopObserving = observeSize(container, ({ width: w, height: h }) => {
        const rows = words.length;
        const tableRows = readOnly ? 0 : glyphs.length;
        const side = !readOnly && h < 320 && w > h * 1.5;
        root.classList.toggle('side', side);
        const sideTable = 11 * SIDE_CELL + 10;
        const sumPx = Math.max(14, Math.floor(side
            ? Math.min((w - sideTable - 34) / (width + 1.4), (h - 8) / (rows + 0.3), 34)
            : Math.min((w - 4) / (width + 1.4), readOnly ? (h - 8) / (rows + 0.3) : h * 0.3 / rows, 34)));
        root.style.setProperty('--sum', `${sumPx}px`);
        if (!tableRows) return;
        if (side) {
            root.style.setProperty('--cell', `${SIDE_CELL}px`);
            return;
        }
        // w は入れ物の余白を含むので、幅は中身の幅で測る。11列と、すき間の 10px が収まる大きさ
        const cell = Math.floor(Math.min(((root.clientWidth || w - 20) - 10) / 11, (h - sumPx * rows - 40) / (tableRows + 0.2), 36));
        root.style.setProperty('--cell', `${Math.max(18, cell)}px`);
    });

    const paint = () => {
        const values = givens.map((g, i) => (g >= 0 ? g : state.values[i]));
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        for (const { node, small, letter } of digitNodes) {
            small.textContent = values[letter] >= 0 ? String(values[letter]) : '';
            node.classList.toggle('bad', errors.has(letter));
        }
        sum.setAttribute('aria-label', `筆算。${words.slice(0, -1).join(' たす ')} は ${words[words.length - 1]}。${glyphs.map((g, i) => (values[i] >= 0 ? `${g}は${values[i]}` : '')).filter(Boolean).join('、')}`);
        names.forEach((name, i) => {
            name.textContent = errors.has(i) ? `${glyphs[i]}！` : glyphs[i];
            name.classList.toggle('bad', errors.has(i));
        });
        buttons.forEach((button, index) => {
            const letter = Math.floor(index / 10);
            const digit = index % 10;
            const chosen = values[letter] === digit;
            const given = chosen && givens[letter] >= 0;
            const out = !chosen && Boolean(state.elim[letter] & bit(digit));
            const used = !chosen && !out && (values[letter] >= 0 || values.includes(digit));
            const was = button.classList.contains('recommended');
            button.className = `${chosen ? 'on' : ''}${given ? ' given' : ''}${out ? ' out' : ''}${lit.has(index) ? ' recommended' : ''}`.trim();
            const text = chosen ? String(digit) : out ? '✕' : used ? '・' : String(digit);
            if (button.textContent !== text) button.textContent = text;
            // 表を送る横画面では、ヒントのマスが見える所まで送る
            if (!was && lit.has(index) && root.classList.contains('side')) button.scrollIntoView({ block: 'nearest' });
            button.setAttribute('aria-label', `${glyphs[letter]}に${digit}：${given ? 'はじめから分かっている' : chosen ? '決めた' : out ? '消した' : used ? '使われている' : '空き'}`);
        });
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(sum, { duration: 380, scale: 1.05 });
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
            root.remove();
        }
    };
}
