/**
 * アクアリウムの画面
 * 盤は太い線で水槽に分かれる。右に各行の数字、下に各列の数字を描く
 * マスを押すと、その水槽の水が、そのマスの高さまで入る。水面のマスをもう一度押すと、水が1段減る
 * キーボードは、矢印で動き、スペース・Enter で押したのと同じ、0 でその水槽の水を抜く
 * 色だけで区別しない：水は青の塗りと水面の波線、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * いまの水で数が合った行・列の数字は、下に線が出る。超えた数字は、赤で「！」を付ける
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { tanksOf, lineStatus, levelAfterTap, isWet, surfaceRow } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.aqua { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.aqua svg { display: block; touch-action: none; cursor: pointer; }
.aqua .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1; }
.aqua .cell.wet { fill: var(--water); }
.aqua .cell.selected { stroke: var(--accent-strong); stroke-width: 3.4; }
.aqua .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.aqua .cell.wet.recommended { fill: var(--water); }
.aqua .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.aqua rect { transform-box: fill-box; transform-origin: center; }
.aqua text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.aqua .target { fill: var(--ink); font-weight: 800; }
.aqua .target.over { fill: var(--error); }
.aqua .wall { stroke: var(--ink); stroke-width: 3.2; stroke-linecap: round; pointer-events: none; }
.aqua .wave { fill: none; stroke: var(--water-surface); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.aqua .bang { fill: var(--error); font-weight: 800; }
.aqua .okline { stroke: var(--accent-strong); stroke-width: 2.6; stroke-linecap: round; pointer-events: none; }
.aqua.solved .okline { display: none; }
.aqua-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すと、そのマスの高さまで水が入ります。水面のマスをもう一度押すと、水が減ります';

// 水面の波線：水面の行の、水槽のマスの上の辺に沿って、なみなみの線を引く
function wavePath(cells, size, row) {
    const columns = cells.filter(cell => Math.floor(cell / size) === row).map(cell => cell % size).sort((a, b) => a - b);
    let d = '';
    let k = 0;
    while (k < columns.length) {
        let end = k;
        while (end + 1 < columns.length && columns[end + 1] === columns[end] + 1) end++;
        const x0 = columns[k];
        const x1 = columns[end] + 1;
        const y = row + 0.12;
        d += `M${x0 + 0.04} ${y}`;
        const steps = Math.max(2, Math.round((x1 - x0) * 2));
        for (let s = 0; s < steps; s++) {
            const xa = x0 + ((x1 - x0) * (s + 0.5)) / steps;
            const xb = x0 + ((x1 - x0) * (s + 1)) / steps;
            d += ` Q${xa} ${y + (s % 2 ? 0.1 : -0.1)} ${xb - (s === steps - 1 ? 0.04 : 0)} ${y}`;
        }
        k = end + 1;
    }
    return d;
}

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('aquarium', CSS);
    const { size, regions, rows, cols } = puzzle;
    const tanks = tanksOf(puzzle);
    const n = size * size;
    const span = size + 1;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevLevels = null;
    let wasSolved = false;

    const root = el('div', { class: 'aqua' });
    const board = svg('svg', { viewBox: `-0.1 -0.1 ${span + 0.2} ${span + 0.2}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'aqua-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const fs = size >= 8 ? 0.4 : 0.5;
    const labelAt = (cls, x, y, text, fontSize) => {
        const t = svg('text', { class: cls, x: x + 0.5, y: y + 0.5, 'font-size': fontSize });
        t.textContent = String(text);
        board.append(t);
        return t;
    };

    const rects = [];
    const bangs = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: 'cell', x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        rects.push(rect);
    }
    // 水面の波線（水槽ごとに1本。水の量が変わるたびに引き直す）
    const waves = tanks.map(() => {
        const path = svg('path', { class: 'wave', 'vector-effect': 'non-scaling-stroke' });
        board.append(path);
        return path;
    });
    // 水槽の壁（となりが別の水槽か、盤の外のところ）
    const wall = (x1, y1, x2, y2) => board.append(svg('line', { class: 'wall', x1, y1, x2, y2, 'vector-effect': 'non-scaling-stroke' }));
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        if (x === 0 || regions[i - 1] !== regions[i]) wall(x, y, x, y + 1);
        if (x === size - 1) wall(x + 1, y, x + 1, y + 1);
        if (y === 0 || regions[i - size] !== regions[i]) wall(x, y, x + 1, y);
        if (y === size - 1) wall(x, y + 1, x + 1, y + 1);
    }
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.24 });
        bang.textContent = '！';
        board.append(bang);
        bangs.push(bang);
    }
    // 数字（行は右、列は下）と、合っているときの線
    const targets = [];
    const okLines = [];
    for (let line = 0; line < 2 * size; line++) {
        const isRow = line < size;
        const k = isRow ? line : line - size;
        const value = isRow ? rows[k] : cols[k];
        const x = isRow ? size : k;
        const y = isRow ? k : size;
        const text = labelAt('target', x, y, value, fs);
        const ok = svg('line', { class: 'okline', x1: x + 0.3, x2: x + 0.7, y1: y + 0.84, y2: y + 0.84, 'vector-effect': 'non-scaling-stroke' });
        board.append(ok);
        targets.push(text); okLines.push(ok);
    }

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : NOTE_HEIGHT + 8;
        const px = Math.max(14, Math.min((width - 4) / (span + 0.2), (height - extra - 4) / (span + 0.2), 56));
        board.setAttribute('width', Math.floor(px * (span + 0.2)));
        board.setAttribute('height', Math.floor(px * (span + 0.2)));
        note.style.width = `${Math.min(width - 4, Math.max(px * span, 300))}px`;
    });

    const paint = () => {
        const levels = state.levels;
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const status = lineStatus(puzzle, levels);
        const wetNow = new Array(n).fill(false);
        for (let i = 0; i < n; i++) {
            const g = regions[i];
            const wet = isWet(tanks[g], size, i, levels[g]);
            wetNow[i] = wet;
            rects[i].classList.toggle('wet', wet);
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${wet ? '水あり' : '水なし'}`);
        }
        tanks.forEach((t, g) => {
            const row = surfaceRow(t, levels[g]);
            waves[g].setAttribute('d', row === null ? '' : wavePath(t.cells, size, row));
        });
        status.forEach((s, line) => {
            targets[line].classList.toggle('over', s.over);
            okLines[line].style.display = s.ok ? '' : 'none';
        });
        const solvedNow = Boolean(decoration.solved);
        if (prevLevels) {
            tanks.forEach((t, g) => {
                if (levels[g] > prevLevels[g]) for (const cell of t.cells) if (wetNow[cell]) Motion.popIn(rects[cell], { duration: 200 });
            });
        }
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevLevels = levels.slice();
        root.classList.toggle('solved', solvedNow);
    };

    const tap = (cell) => {
        if (readOnly || decoration.solved || cell < 0 || cell >= n) return;
        onInput({ type: 'level', region: regions[cell], level: levelAfterTap(puzzle, state.levels, cell) });
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0) return;
        const target = event.target;
        if (target.dataset?.cell === undefined) return;
        event.preventDefault();
        selected = Number(target.dataset.cell);
        tap(selected);
        paint();
    });

    const onKey = (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(event.target?.tagName ?? '')) return;
        if (!root.isConnected || decoration.solved) return;
        const moves = { ArrowUp: -size, ArrowDown: size, ArrowLeft: -1, ArrowRight: 1 };
        if (moves[event.key]) {
            if (selected < 0) selected = 0;
            else {
                const to = selected + moves[event.key];
                const sameRow = Math.abs(moves[event.key]) === 1 ? Math.floor(to / size) === Math.floor(selected / size) : true;
                if (to >= 0 && to < n && sameRow) selected = to;
            }
            paint();
        } else if (selected >= 0 && (event.key === ' ' || event.key === 'Enter')) tap(selected);
        else if (selected >= 0 && ['0', 'Backspace', 'Delete'].includes(event.key)) onInput({ type: 'level', region: regions[selected], level: 0 });
        else return;
        event.preventDefault();
    };
    if (!readOnly) document.addEventListener('keydown', onKey);

    paint();
    return {
        update(nextState, options = {}) {
            state = nextState;
            decoration = options;
            if (options.highlight?.length) selected = options.highlight[0];
            if (options.errors?.length) {
                note.textContent = '！のマスは、いまの時点でまちがいです（水が入ったマスの数が、数字を超えています）。赤い数字も同じです';
            } else note.textContent = LEGEND;
            paint();
        },
        destroy() {
            stopObserving();
            document.removeEventListener('keydown', onKey);
            root.remove();
        }
    };
}
