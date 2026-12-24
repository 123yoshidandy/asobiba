/**
 * 鏡と宝石の画面：盤と、残りの鏡の数
 * 色だけで区別しない：光が通った宝石は形が塗りになって ✓、分かれる鏡は二重線、まちがいは破線の枠と「！」
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { trace, isSplitter } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.ml01 { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; overflow: hidden; }
.ml01 > svg { display: block; flex: none; touch-action: manipulation; user-select: none; }
.ml01-cell { fill: var(--cell-bg); stroke: var(--line); stroke-width: 2; }
.ml01-cell.open { cursor: pointer; }
.ml01-wall { fill: var(--ink-soft); }
.ml01-beam { stroke: #e8890c; stroke-width: 9; stroke-linecap: round; fill: none; pointer-events: none; }
.ml01-source { fill: #e8890c; stroke: var(--ink); stroke-width: 3; }
.ml01-gem { fill: none; stroke: #2f6f8f; stroke-width: 7; stroke-linejoin: round; pointer-events: none; }
.ml01-gem.lit { fill: #7fd8f0; }
.ml01-check { stroke: var(--ink); stroke-width: 6; fill: none; pointer-events: none; }
.ml01-mirror { stroke: var(--ink); stroke-width: 10; stroke-linecap: round; pointer-events: none; }
.ml01-mirror.split { stroke-width: 4; }
.ml01-mirror.idle { opacity: .5; }
.ml01-bad { fill: none; stroke: var(--error); stroke-width: 6; stroke-dasharray: 12 8; pointer-events: none; }
.ml01-bang { fill: var(--error); font-weight: 800; pointer-events: none; }
.ml01-hint { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 8; pointer-events: none; }
.ml01-count { flex: none; margin: 0; font-size: 14px; font-weight: 800; color: var(--ink); }
`;

const S = 100;
const M = 36; // 盤の外の、光の入口の幅

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('mirror-light', CSS);
    const { size, source, gems, walls } = puzzle;
    let state = initial;
    let decoration = {};
    let wasSolved = false;
    const root = el('div', { class: 'ml01' });
    const full = size * S + M * 2;
    const board = svg('svg', { viewBox: `${-M} ${-M} ${full} ${full}`, role: 'group', 'aria-label': `${size}×${size}の盤` });
    const note = el('p', { class: 'ml01-count' });
    root.append(board);
    if (!readOnly) root.append(note);
    container.replaceChildren(root);

    const at = (i) => [(i % size) * S, Math.floor(i / size) * S];
    const center = (i) => at(i).map(v => v + S / 2);
    // 盤の外の点（i から dir の向きに、端まで）
    const edgePoint = (i, dir) => {
        const [x, y] = center(i);
        const d = S / 2 + M * 0.7;
        return [[x + d, y], [x, y + d], [x - d, y], [x, y - d]][dir];
    };

    // 押すと次の形へ。使い切った種類は飛ばす
    function cycle(index) {
        const now = state.cells[index];
        const others = state.cells.filter((_, i) => i !== index);
        const room = (v) => !v || (isSplitter(v) ? others.filter(isSplitter).length < puzzle.splitters : others.filter(x => x === 1 || x === 2).length < puzzle.mirrors);
        for (let k = 1; k <= 5; k++) {
            const value = (now + k) % 5;
            if (room(value)) return value;
        }
        return 0;
    }

    function paint() {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const light = trace(puzzle, state.cells);
        const parts = [];
        for (let i = 0; i < size * size; i++) {
            const [x, y] = at(i);
            const fixed = gems.includes(i) || walls.includes(i);
            const value = state.cells[i];
            const name = walls.includes(i) ? '壁' : gems.includes(i) ? '宝石' : ['空き', '／の鏡', '＼の鏡', '分かれる鏡の／', '分かれる鏡の＼'][value];
            const rect = svg('rect', { class: `ml01-cell${fixed || readOnly ? '' : ' open'}`, x, y, width: S, height: S, 'aria-label': `${Math.floor(i / size) + 1}行${(i % size) + 1}列、${name}` });
            if (!fixed && !readOnly) rect.addEventListener('click', () => { if (!decoration.solved) onInput({ type: 'set', index: i, value: cycle(i) }); });
            parts.push(rect);
            if (walls.includes(i)) parts.push(svg('rect', { class: 'ml01-wall', x: x + 12, y: y + 12, width: S - 24, height: S - 24, rx: 8 }));
            if (lit.has(i)) parts.push(svg('rect', { class: 'ml01-hint recommended', x: x + 5, y: y + 5, width: S - 10, height: S - 10, rx: 10 }));
        }
        // 光
        let d = '';
        for (const [from, cell, dir] of light.segments) {
            const start = from < 0 ? edgePoint(source.cell, (source.dir + 2) % 4) : center(from);
            let end;
            if (from < 0) end = center(source.cell);
            else if (cell < 0) end = edgePoint(from, dir);
            else if (walls.includes(cell)) end = center(cell).map((v, axis) => (v + center(from)[axis]) / 2);
            else end = center(cell);
            d += `M${start[0]} ${start[1]}L${end[0]} ${end[1]}`;
        }
        parts.push(svg('path', { class: 'ml01-beam', d }));
        const [sx, sy] = edgePoint(source.cell, (source.dir + 2) % 4);
        parts.push(svg('circle', { class: 'ml01-source', cx: sx, cy: sy, r: M * 0.45 }));
        for (const g of gems) {
            const [x, y] = center(g);
            const on = light.lit.has(g);
            parts.push(svg('path', { class: `ml01-gem${on ? ' lit' : ''}`, d: `M${x - 30} ${y - 8}L${x - 14} ${y - 28}H${x + 14}L${x + 30} ${y - 8}L${x} ${y + 30}Z` }));
            if (on) parts.push(svg('path', { class: 'ml01-check', d: `M${x - 13} ${y - 3}l10 10l18-20` }));
        }
        state.cells.forEach((v, i) => {
            if (!v) return;
            const [x, y] = at(i);
            const up = v === 1 || v === 3;
            const line = (shift) => svg('line', {
                class: `ml01-mirror${isSplitter(v) ? ' split' : ''}${light.lit.has(i) ? '' : ' idle'}`,
                x1: x + 16 + shift, y1: up ? y + S - 16 : y + 16, x2: x + S - 16 + shift, y2: up ? y + 16 : y + S - 16
            });
            parts.push(...(isSplitter(v) ? [line(-8), line(8)] : [line(0)]));
            if (errors.has(i)) {
                const bang = svg('text', { class: 'ml01-bang', x: x + 18, y: y + 24, 'font-size': 34, 'text-anchor': 'middle' });
                bang.textContent = '！';
                parts.push(svg('rect', { class: 'ml01-bad', x: x + 6, y: y + 6, width: S - 12, height: S - 12 }), bang);
            }
        });
        board.replaceChildren(...parts);
        const used = state.cells.filter(v => v === 1 || v === 2).length;
        const split = state.cells.filter(isSplitter).length;
        note.textContent = `鏡 ${used}/${puzzle.mirrors}${puzzle.splitters ? `　分かれる鏡 ${split}/${puzzle.splitters}` : ''}　宝石 ${gems.filter(g => light.lit.has(g)).length}/${gems.length}`;
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.03 });
        wasSolved = solvedNow;
    }

    const stopObserving = observeSize(container, ({ width, height }) => {
        const side = Math.floor(Math.max(60, Math.min(width, height - (readOnly ? 0 : 28), 520)));
        board.setAttribute('width', String(side));
        board.setAttribute('height', String(side));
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
