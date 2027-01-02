/**
 * アクアリウムの画面
 * 盤は太い線で水槽に分かれる。右に各行の数字、下に各列の数字を描く
 * マスを押すと、その水槽の水が、そのマスの高さまで入る。水面のマスをもう一度押すと、水が1段減る
 * 押したまま上下に動かすと、水面が指の行に付いてくる（水槽の底より下なら空）。指を離したときに1つの入力として送る
 * 新しく水が入ったマスは下の段から順に現れ、抜けたマスは上の段から順に消える
 * ヒントが理由にする行・列は、数字を枠で囲む（highlight の n*n + 線の番号）
 * 色だけで区別しない：水は青の塗り（マスの格子線と水面の波線は描かない。水槽の境目は太い壁だけ）、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * いまの水で数が合った行・列の数字は、下に線が出る。超えた数字は、赤で「！」を付ける
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { tanksOf, lineStatus, levelAfterTap, isWet, lineName, targetOf } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.aqua { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.aqua svg { display: block; touch-action: none; cursor: pointer; }
.aqua .cell { fill: var(--cell-bg); stroke: none; shape-rendering: crispEdges; }
.aqua .cell.wet { fill: var(--water); }
.aqua .cell.selected { stroke: var(--accent-strong); stroke-width: 3.4; }
.aqua .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.aqua .cell.wet.recommended { fill: var(--water); }
.aqua .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.aqua rect { transform-box: fill-box; transform-origin: center; }
.aqua text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.aqua .target { fill: var(--ink); font-weight: 800; }
.aqua .target.over { fill: var(--error); }
.aqua .drain { fill: var(--water); pointer-events: none; }
.aqua .lit { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; pointer-events: none; }
.aqua .wall { stroke: var(--ink); stroke-width: 3.2; stroke-linecap: round; pointer-events: none; }
.aqua .bang { fill: var(--error); font-weight: 800; }
.aqua .okline { stroke: var(--accent-strong); stroke-width: 2.6; stroke-linecap: round; pointer-events: none; }
.aqua.solved .okline { display: none; }
.aqua-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const LEGEND = 'マスを押すと、その高さまで水が入ります。水面をもう一度押すと減ります。押したまま上下に動かせます';
const ROW_DELAY = 50; // 水が1段ずつ増え減りする間隔（ミリ秒）

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('aquarium', CSS);
    const { size, regions, rows, cols } = puzzle;
    const tanks = tanksOf(puzzle);
    const n = size * size;
    const span = size + 1;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let stroke = null; // 押している途中 { tank, cell（押し始め）, level（今の見た目の量）, moved }
    let prevWet = null;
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
    // 抜けていく水の絵を入れる所（壁や数字より下）
    const drains = svg('g');
    board.append(drains);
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
    const marks = [];
    for (let line = 0; line < 2 * size; line++) {
        const isRow = line < size;
        const k = isRow ? line : line - size;
        const value = isRow ? rows[k] : cols[k];
        const x = isRow ? size : k;
        const y = isRow ? k : size;
        const mark = svg('rect', { class: 'lit', x: x + 0.1, y: y + 0.1, width: 0.8, height: 0.8, rx: 0.15, 'vector-effect': 'non-scaling-stroke' });
        board.append(mark);
        marks.push(mark);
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

    const drain = (cell, delay) => {
        if (!Motion.enabled()) return;
        const rect = svg('rect', { class: 'drain', x: cell % size, y: Math.floor(cell / size), width: 1, height: 1 });
        drains.append(rect);
        const length = Motion.ms(160);
        const animation = rect.animate([{ opacity: 1 }, { opacity: 0 }], { duration: length, delay: Motion.ms(delay), fill: 'both' });
        Motion.track(animation, length + Motion.ms(delay));
        const remove = () => rect.remove();
        animation.finished.then(remove, remove);
    };

    const paint = () => {
        const levels = state.levels.slice();
        if (stroke) levels[stroke.tank] = stroke.level;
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
        status.forEach((s, line) => {
            marks[line].style.display = lit.has(n + line) ? '' : 'none';
            targets[line].classList.toggle('over', s.over);
            okLines[line].style.display = s.ok ? '' : 'none';
        });
        const solvedNow = Boolean(decoration.solved);
        if (prevWet) {
            tanks.forEach((t) => {
                const rowOf = (cell) => Math.floor(cell / size);
                const added = t.cells.filter(c => wetNow[c] && !prevWet[c]);
                const removed = t.cells.filter(c => !wetNow[c] && prevWet[c]);
                const bottom = Math.max(...added.map(rowOf));
                const top = Math.min(...removed.map(rowOf));
                added.forEach(c => Motion.fadeIn(rects[c], { duration: 160, delay: (bottom - rowOf(c)) * ROW_DELAY }));
                removed.forEach(c => drain(c, (rowOf(c) - top) * ROW_DELAY));
            });
        }
        const over = errors.size ? status.find(s => s.over) : null;
        note.textContent = over ? `！のマス：${lineName(size, over.line)}の水のマスが、数字の ${targetOf(puzzle, over.line)} を超えています` : LEGEND;
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevWet = wetNow;
        root.classList.toggle('solved', solvedNow);
    };

    // 指の高さの行（盤の外は、いちばん近い行。盤の下の数字の行は size）
    const rowAt = (event) => {
        const rect = board.getBoundingClientRect();
        const unit = rect.height / (span + 0.2);
        return Math.min(size, Math.max(0, Math.floor((event.clientY - rect.top) / unit - 0.1)));
    };
    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || stroke) return;
        const target = event.target;
        if (target.dataset?.cell === undefined) return;
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        selected = Number(target.dataset.cell);
        stroke = { id: event.pointerId, tank: regions[selected], cell: selected, level: levelAfterTap(puzzle, state.levels, selected), moved: false };
        paint();
    });
    board.addEventListener('pointermove', (event) => {
        if (stroke?.id !== event.pointerId) return;
        const row = rowAt(event);
        // 押し始めの行にいる間は、押しただけと同じ扱い
        if (!stroke.moved && row === Math.floor(stroke.cell / size)) return;
        const tank = tanks[stroke.tank];
        const level = Math.min(tank.k, Math.max(0, tank.rmax - row + 1));
        stroke.moved = true;
        if (level === stroke.level) return;
        stroke.level = level;
        paint();
    });
    board.addEventListener('pointerup', (event) => {
        if (stroke?.id !== event.pointerId) return;
        const { tank, level } = stroke;
        stroke = null;
        const before = state.levels[tank];
        if (level !== before) onInput({ type: 'level', region: tank, level, ...(level < before ? { value: 0 } : {}) });
        paint();
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
        board.addEventListener(type, (event) => {
            if (stroke?.id !== event.pointerId) return;
            stroke = null;
            paint();
        });
    }

    paint();
    return {
        update(nextState, options = {}) {
            state = nextState;
            decoration = options;
            if (options.highlight?.length) selected = options.highlight[0];
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
