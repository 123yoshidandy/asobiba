/**
 * ペグソリティアの画面
 * 駒を押すと選ばれ、飛べる先の穴に印が出る。印の穴を押すと飛ぶ（駒をなぞって、印の穴で離してもよい）
 * 飛んだ先の駒は、ぽんと置かれ、飛び越された駒は、すっと消える。盤の下に、のこりの駒の数と手数を出す
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { COLS, boardInfo, pegsAfter, pegsOf, countPegs, legalMoves, holeOf } from './logic.js';

const CSS = `
.peg-solitaire { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.peg-solitaire .area { flex: none; display: flex; align-items: center; justify-content: center; }
.peg-solitaire svg { display: block; touch-action: none; cursor: pointer; }
.peg-solitaire .tray { fill: #9a6a38; stroke: #5e3d1e; stroke-width: 2; }
.peg-solitaire .hole { fill: #5a3818; stroke: #3d2410; stroke-width: 1.5; }
.peg-solitaire .peg { fill: #f4ead0; stroke: #7d6a45; stroke-width: 1.5; transform-box: fill-box; transform-origin: center; transition: transform .1s; }
.peg-solitaire .shine { fill: #fff; opacity: .6; pointer-events: none; }
.peg-solitaire .peg.land { animation: peg-solitaire-land .22s ease-out; }
.peg-solitaire .peg.selected { fill: #fff6d6; stroke: var(--accent-strong); stroke-width: 3; transform: scale(1.1); }
.peg-solitaire .ghost { fill: #f4ead0; stroke: #7d6a45; stroke-width: 1.5; pointer-events: none; transform-box: fill-box; transform-origin: center; animation: peg-solitaire-gone .26s ease-in forwards; }
.peg-solitaire .target { fill: #ffe9a8; stroke: #fff6d6; stroke-width: 1.5; pointer-events: none; opacity: .95; }
.peg-solitaire .mark { fill: transparent; pointer-events: none; }
.peg-solitaire .mark.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.5; }
.peg-solitaire.solved .tray { stroke: var(--accent-strong); stroke-width: 4; }
.peg-solitaire .count { flex: none; margin: 0; height: 24px; line-height: 20px; align-content: center; text-align: center; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; }
.peg-solitaire .count b { color: var(--ink); font-size: 18px; }
.peg-solitaire .count.solved { color: var(--accent-strong); font-weight: 700; }
.peg-solitaire .count.stuck { color: var(--accent-strong); }
/* 狭い画面では知らせが2行になるので、先に2行分の高さを取る（文が変わっても盤が動かないように） */
@media (max-width: 359px) { .peg-solitaire .count { height: 40px; } }
@keyframes peg-solitaire-land { 0% { transform: scale(1.35); opacity: .4; } 100% { transform: scale(1); opacity: 1; } }
@keyframes peg-solitaire-gone { 0% { transform: scale(1); opacity: 1; } 100% { transform: scale(.3); opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
    .peg-solitaire .peg { transition: none; }
    .peg-solitaire .peg.land { animation: none; }
    .peg-solitaire .ghost { display: none; }
}
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('peg-solitaire', CSS);
    const info = boardInfo(puzzle.board);
    const hole = holeOf(puzzle);
    let state = initial;
    let decoration = {};
    let pegs = pegsOf(puzzle);
    let selected = -1;
    let targets = new Set();
    let down = -1;
    let downWasSelected = false;
    let downWasTarget = false;

    const root = el('div', { class: 'peg-solitaire' });
    const area = el('div', { class: 'area' });
    const board = svg('svg', { viewBox: `0 0 ${COLS} ${COLS}`, role: 'img', 'aria-label': '盤面' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    area.append(board);
    root.append(area);
    if (!readOnly) root.append(count);
    container.replaceChildren(root);

    board.append(svg('rect', { class: 'tray', x: 0, y: 0, width: COLS, height: COLS, rx: 0.4, 'vector-effect': 'non-scaling-stroke' }));
    const holes = new Map();
    const pegNodes = new Map();
    const shines = new Map();
    const targetNodes = new Map();
    const marks = new Map();
    for (const cell of info.cells) {
        const x = cell % COLS + 0.5;
        const y = Math.floor(cell / COLS) + 0.5;
        const holeNode = svg('circle', { class: 'hole', cx: x, cy: y, r: 0.2, 'vector-effect': 'non-scaling-stroke' });
        holes.set(cell, holeNode);
        board.append(holeNode);
    }
    for (const cell of info.cells) {
        const x = cell % COLS + 0.5;
        const y = Math.floor(cell / COLS) + 0.5;
        const target = svg('circle', { class: 'target', cx: x, cy: y, r: 0.15, 'vector-effect': 'non-scaling-stroke' });
        target.style.display = 'none';
        const peg = svg('circle', { class: 'peg', cx: x, cy: y, r: 0.37, 'vector-effect': 'non-scaling-stroke' });
        const shine = svg('circle', { class: 'shine', cx: x - 0.11, cy: y - 0.12, r: 0.1 });
        const mark = svg('circle', { class: 'mark', cx: x, cy: y, r: 0.45, 'vector-effect': 'non-scaling-stroke' });
        peg.style.display = 'none';
        shine.style.display = 'none';
        targetNodes.set(cell, target);
        pegNodes.set(cell, peg);
        shines.set(cell, shine);
        marks.set(cell, mark);
        board.append(target, peg, shine);
    }
    marks.forEach(mark => board.append(mark));

    const stopObserving = observeSize(container, ({ width, height }) => {
        // 盤の下ののこりの数の表示（ふつうは24px、狭い画面は40px）とすきま（10px）を引いた残りに収める
        const room = readOnly ? height : height - (count.offsetHeight || 24) - 10;
        // 画面の端にぴったりつかないよう、左右に少しあける（遊び方の図は、入れ物いっぱいに描く）
        const size = Math.floor(Math.min(readOnly ? width : width - 16, room, 64 * COLS));
        board.setAttribute('width', size);
        board.setAttribute('height', size);
    });

    const select = (cell) => {
        selected = cell;
        targets = new Set(cell >= 0 ? legalMoves(puzzle.board, pegs).filter(m => m.from === cell).map(m => m.to) : []);
        paintSelection();
    };

    function paintSelection() {
        for (const cell of info.cells) {
            pegNodes.get(cell).classList.toggle('selected', cell === selected);
            targetNodes.get(cell).style.display = targets.has(cell) ? '' : 'none';
        }
    }

    // 飛び越された駒を、消える途中の絵で見せる
    const ghost = (cell) => {
        const node = svg('circle', { class: 'ghost', cx: cell % COLS + 0.5, cy: Math.floor(cell / COLS) + 0.5, r: 0.37, 'vector-effect': 'non-scaling-stroke' });
        board.insertBefore(node, marks.get(info.cells[0]));
        setTimeout(() => node.remove(), 300);
    };

    const paint = (before = null) => {
        const now = pegsAfter(puzzle, state.moves) ?? pegsOf(puzzle);
        pegs = now;
        for (const cell of info.cells) {
            const has = now[cell] === 1;
            const peg = pegNodes.get(cell);
            peg.style.display = has ? '' : 'none';
            shines.get(cell).style.display = has ? '' : 'none';
            peg.classList.remove('land');
            if (before && before[cell] === 1 && !has) ghost(cell);
            if (before && before[cell] !== 1 && has) {
                void peg.getBoundingClientRect();
                peg.classList.add('land');
            }
        }
        selected = -1;
        targets = new Set();
        paintSelection();
        const highlight = new Set(decoration.highlight ?? []);
        marks.forEach((mark, cell) => mark.classList.toggle('recommended', highlight.has(cell)));
        root.classList.toggle('solved', Boolean(decoration.solved));
        count.classList.toggle('solved', Boolean(decoration.solved));
        const left = countPegs(now);
        const stuck = !decoration.solved && left > 1 && legalMoves(puzzle.board, now).length === 0;
        count.classList.toggle('stuck', stuck);
        if (decoration.solved) {
            const last = info.cells.find(cell => now[cell] === 1);
            count.textContent = last === hole ? `ぴったり！ はじめの穴に1個、${state.moves.length} 手` : `クリア！ 最後の1個、${state.moves.length} 手`;
        } else if (stuck) {
            count.innerHTML = `手詰まり（のこり <b>${left}</b> 個）。待ったで戻れます`;
        } else {
            count.innerHTML = `のこり <b>${left}</b> 個　${Number(state.moves?.length) || 0} 手`;
        }
    };

    const cellOf = (event) => {
        const cell = cellAt(board.getBoundingClientRect(), COLS, COLS, event.clientX, event.clientY);
        return info.has(cell) ? cell : -1;
    };
    if (!readOnly) {
        board.addEventListener('pointerdown', (event) => {
            if (decoration.solved || event.button > 0) return;
            event.preventDefault();
            const cell = cellOf(event);
            down = cell;
            downWasSelected = cell >= 0 && cell === selected;
            downWasTarget = targets.has(cell);
            if (cell < 0 || downWasTarget) return;
            // 飛べる駒なら選ぶ（なぞって動かせるように、押した時点で選ぶ）。飛べない駒・空の穴なら選びを外す
            if (pegs[cell] === 1 && legalMoves(puzzle.board, pegs).some(m => m.from === cell)) select(cell);
            else select(-1);
        });
        board.addEventListener('pointerup', (event) => {
            const cell = cellOf(event);
            const start = down;
            down = -1;
            if (decoration.solved || start < 0 || cell < 0) return;
            if (selected >= 0 && targets.has(cell) && (cell !== start || downWasTarget)) {
                onInput({ from: selected, to: cell });
            } else if (cell === start && downWasSelected) {
                select(-1);
            }
        });
        board.addEventListener('pointercancel', () => { down = -1; });
    }

    paint();
    return {
        update(next, options = {}) {
            const before = pegs;
            state = next;
            decoration = options;
            paint(before);
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
