/**
 * フラッドイットの画面
 * N×N の盤（左上の領域には、白い枠を付ける）と、色のパレットを出す。パレットの色を押すと、領域がその色に塗り替わる
 * 盤の下に、手数と上限を出し、クリアすると ★ を出す。マスには色の番号（パレットと同じ数字）を薄く書き、色だけに頼らずに見分けられるようにする
 * 領域の隣にない色・手数がないときに押すと、盤の下に理由を出す
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { boardAfter, startBoard, options, isComplete, colorName, starsFor } from './logic.js';

const CELL = 40; // 1マスの大きさ（viewBox の単位）
const CHIP = 6; // 領域の枠の内側のすきま

const OUT_TEXT = '手数切れ。「待った」か「最初から」で戻れます';

// 色の並び（色覚にかかわらず分かるよう、色相と明るさを変えてある。番号も添える）
export const PALETTE = ['#d9453a', '#f1c232', '#3fa34d', '#3a78d1', '#8a55b8', '#ee8fb4'];

// 横向きの低い画面では、盤を高さいっぱいに広げて、色のボタンと手数を盤の右に置く
const SIDE_QUERY = '(orientation: landscape) and (max-height: 500px)';
const SIDE_WIDTH = 170;
const SIDE_GAP = 12;

const CSS = `
.flood-it { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.flood-it .area { flex: none; display: flex; align-items: center; justify-content: center; }
.flood-it svg { display: block; user-select: none; -webkit-user-select: none; }
.flood-it .cell { transition: fill .14s; }
.flood-it .num { fill: #fff; opacity: .5; stroke: rgba(0, 0, 0, .35); stroke-width: 2.2; paint-order: stroke; font-weight: 800; text-anchor: middle; pointer-events: none; }
.flood-it .mine { fill: none; stroke: #fff; stroke-width: 3.2; pointer-events: none; }
.flood-it .frame { fill: none; stroke: var(--accent-strong); stroke-width: 2; }
.flood-it.solved .frame { stroke-width: 4; }
.flood-it .palette { flex: none; display: flex; gap: 8px; justify-content: center; }
.flood-it .swatch { flex: none; width: 46px; height: 46px; border-radius: 12px; border: 3px solid rgba(0, 0, 0, .28); color: #fff; font: inherit; font-size: 18px; font-weight: 800; text-shadow: 0 0 3px rgba(0, 0, 0, .7), 0 0 1px #000; cursor: pointer; padding: 0; touch-action: manipulation; }
.flood-it .swatch:active { transform: scale(.94); }
.flood-it .swatch.dead { opacity: .6; }
.flood-it .swatch.current { box-shadow: inset 0 0 0 3px #fff; }
.flood-it .swatch.recommended { border-color: var(--hint); box-shadow: 0 0 0 4px var(--hint-fill), 0 0 0 6px var(--hint); }
.flood-it.readonly { gap: 6px; }
.flood-it.readonly .palette { gap: 5px; }
.flood-it.readonly .swatch { width: 28px; height: 28px; border-width: 2px; border-radius: 8px; font-size: 13px; pointer-events: none; }
.flood-it .count { flex: none; margin: 0; height: 24px; line-height: 24px; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; white-space: nowrap; }
.flood-it .count b { color: var(--ink); font-size: 18px; }
.flood-it .count.solved { color: var(--accent-strong); font-weight: 700; }
.flood-it .count.note { color: var(--accent-strong); }
.flood-it .count.low b { color: #c0392b; }
@media (prefers-reduced-motion: reduce) {
    .flood-it .cell { transition: none; }
}
.flood-it.side { display: grid; grid-template-columns: auto ${SIDE_WIDTH}px; place-content: center; align-items: center; column-gap: ${SIDE_GAP}px; row-gap: 8px; }
.flood-it.side .area { grid-column: 1; grid-row: 1 / span 2; }
.flood-it.side .palette { grid-column: 2; grid-row: 1; flex-wrap: wrap; align-self: end; }
.flood-it.side .count { grid-column: 2; grid-row: 2; align-self: start; justify-self: center; }
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('flood-it', CSS);
    const { size, colors, limit } = puzzle;
    const full = size * CELL;
    let state = initial;
    let decoration = {};
    let board = boardAfter(puzzle, state.moves) ?? startBoard(puzzle);
    let noteTimer = 0;

    const root = el('div', { class: 'flood-it' });
    const area = el('div', { class: 'area' });
    const canvas = svg('svg', { viewBox: `0 0 ${full} ${full}`, role: 'img', 'aria-label': `${size}×${size}の盤。左上から広げます` });
    const palette = el('div', { class: 'palette', role: 'group', 'aria-label': '色のパレット' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    area.append(canvas);
    root.append(area);
    root.append(palette);
    if (!readOnly) root.append(count);
    root.classList.toggle('readonly', readOnly);
    container.replaceChildren(root);

    const cellNodes = [];
    const numNodes = [];
    const mineNodes = [];
    for (let i = 0; i < size * size; i++) {
        const x = (i % size) * CELL;
        const y = Math.floor(i / size) * CELL;
        const rect = svg('rect', { class: 'cell', x, y, width: CELL, height: CELL });
        const mine = svg('rect', { class: 'mine', x: x + CHIP / 2, y: y + CHIP / 2, width: CELL - CHIP, height: CELL - CHIP, rx: 5 });
        const num = svg('text', { class: 'num', x: x + CELL / 2, y: y + CELL / 2, 'font-size': Math.round(CELL * 0.46) });
        cellNodes.push(rect);
        numNodes.push(num);
        mineNodes.push(mine);
        canvas.append(rect);
    }
    mineNodes.forEach(node => canvas.append(node));
    numNodes.forEach(node => canvas.append(node));
    canvas.append(svg('rect', { class: 'frame', x: 0, y: 0, width: full, height: full, 'vector-effect': 'non-scaling-stroke' }));

    // 遊び方の図（readOnly）でも、ヒントの色を見せるためにパレットを出す（押せない）
    const swatches = [];
    for (let color = 0; color < colors; color++) {
        const button = el('button', { type: 'button', class: 'swatch', 'aria-label': `${colorName(color)}（${color + 1}）`, text: String(color + 1) });
        button.style.background = PALETTE[color];
        if (readOnly) button.tabIndex = -1;
        else button.addEventListener('click', () => choose(color));
        swatches.push(button);
        palette.append(button);
    }

    const stopObserving = observeSize(container, ({ width: boxWidth, height: boxHeight }) => {
        // パレット（46px）・手数の表示（24px）・すきま（16px）を引いた残りに、正方形で収める
        const beside = !readOnly && !!globalThis.matchMedia?.(SIDE_QUERY).matches;
        root.classList.toggle('side', beside);
        const room = boxHeight - (beside ? 0 : readOnly ? 44 : 86);
        const width = readOnly ? boxWidth : boxWidth - 16 - (beside ? SIDE_WIDTH + SIDE_GAP : 0);
        const side = Math.max(60, Math.floor(Math.min(width, room, 560)));
        canvas.setAttribute('width', side);
        canvas.setAttribute('height', side);
    });

    const paintCells = () => {
        const cells = puzzle.cells;
        for (let i = 0; i < cells.length; i++) {
            const color = board.region[i] ? board.color : cells[i];
            cellNodes[i].setAttribute('fill', PALETTE[color]);
            numNodes[i].textContent = board.region[i] ? '' : String(color + 1);
            mineNodes[i].style.display = board.region[i] ? '' : 'none';
        }
    };

    // 手数を使い切って、まだそろっていない
    const outOfMoves = () => !readOnly && !decoration.solved && state.moves.length >= limit && !isComplete(board);

    const paintPalette = () => {
        const live = new Set(options(board, colors).map(o => o.color));
        const out = outOfMoves();
        const highlight = new Set(decoration.highlight ?? []);
        swatches.forEach((button, color) => {
            button.classList.toggle('dead', !live.has(color) || Boolean(decoration.solved) || out);
            button.classList.toggle('current', color === board.color);
            button.classList.toggle('recommended', highlight.has(color));
            button.disabled = Boolean(decoration.solved) && !readOnly;
        });
    };

    const paintCount = () => {
        if (readOnly) return;
        clearTimeout(noteTimer);
        count.classList.remove('note');
        count.classList.toggle('solved', Boolean(decoration.solved));
        root.classList.toggle('solved', Boolean(decoration.solved));
        const moves = Number(state.moves?.length) || 0;
        const left = limit - moves;
        count.classList.toggle('low', !decoration.solved && left <= 3);
        if (decoration.solved) {
            const stars = starsFor(puzzle, moves);
            count.innerHTML = `クリア！ <span aria-label="星${stars}つ">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>　${moves} 手（上限 ${limit} 手）`;
        } else if (outOfMoves()) {
            count.classList.add('note');
            count.textContent = OUT_TEXT;
        } else {
            const done = Math.round((board.count / (size * size)) * 100);
            count.innerHTML = `手数 <b>${moves}</b> / ${limit}　領域 ${done}%`;
        }
    };

    // 一時の知らせ（塗れない理由）。しばらくしたら、手数の表示に戻す
    const flash = (text) => {
        if (readOnly) return;
        clearTimeout(noteTimer);
        count.classList.add('note');
        count.textContent = text;
        noteTimer = setTimeout(paintCount, 2200);
    };

    function choose(color) {
        if (readOnly || decoration.solved) return;
        if (outOfMoves()) return; // 理由は、盤の下に出したまま
        if (color === board.color) {
            flash('いまの領域と同じ色です');
            return;
        }
        if (!options(board, colors).some(o => o.color === color)) {
            flash(`${colorName(color)}は、領域の隣にありません`);
            return;
        }
        onInput({ color });
    }

    paintCells();
    paintPalette();
    paintCount();
    return {
        update(next, options_ = {}) {
            state = next;
            decoration = options_;
            board = boardAfter(puzzle, state.moves) ?? startBoard(puzzle);
            paintCells();
            paintPalette();
            paintCount();
        },
        destroy() {
            stopObserving();
            clearTimeout(noteTimer);
            root.remove();
        }
    };
}
