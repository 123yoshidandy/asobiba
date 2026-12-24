/**
 * ビマルの画面
 * マスを押すたびに、空き → 水（波）→ 船 → 空き の順に切り替わる。最初から開いているマス（濃いめの水色）は、押しても動かない（指を離したときに入る。別のマスで離せば取りやめ）
 * 船の形（単独は丸・端は半円・途中は四角）は、つながり方から自動で描き分ける。最初から開いている船は、その形のとおりに描く
 * 色だけで区別しない：船は墨色の形、水は波、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * 行・列の数は、いまの船の数が合えば下線、超えていれば赤い破線の丸
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { analyze, foundShips, fleetCounts, pieceAt, SHIP_NAMES, G_WATER, G_SINGLE, G_TOP, G_BOTTOM, G_LEFT, G_RIGHT, G_MID, errorReason } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.bima { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.bima svg { display: block; touch-action: none; cursor: pointer; }
.bima .ghost { pointer-events: none; }
.bima .ghost-base { fill: var(--cell-bg); opacity: .75; }
.bima .ghost-mark { opacity: .5; }
.bima .cell { fill: var(--sea); stroke: var(--wave); stroke-width: 1.2; }
.bima .cell.fixed { fill: var(--sea-fixed); }
.bima .cell.selected { stroke: var(--accent-strong); stroke-width: 3.2; }
.bima .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.bima .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.bima .wave { fill: none; stroke: var(--wave); stroke-width: 2.2; stroke-linecap: round; pointer-events: none; }
.bima .fixed-wave { stroke: var(--accent-strong); }
.bima .ship { fill: var(--ink); pointer-events: none; transform-box: fill-box; transform-origin: center; }
.bima .ship.fixed-ship { stroke: var(--accent-strong); stroke-width: 0.07; paint-order: stroke; }
.bima text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.bima .bang { fill: var(--error); font-weight: 800; }
.bima .clue { fill: var(--ink); font-weight: 700; }
.bima .clue.done { fill: var(--ink-faint); }
.bima .clue-line { stroke: var(--ink-faint); stroke-width: 2.2; stroke-linecap: round; pointer-events: none; }
.bima .clue-over { fill: none; stroke: var(--error); stroke-width: 2.4; stroke-dasharray: 3 2; pointer-events: none; }
.bima.solved .clue-line { display: none; }
.bima-fleet { display: flex; flex: none; align-items: center; justify-content: center; gap: 12px; height: 24px; margin: 0; padding: 0; list-style: none; white-space: nowrap; }
.bima .bima-fleet svg { touch-action: auto; cursor: default; }
.bima-fleet li { display: flex; align-items: center; gap: 4px; font-size: 13px; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; }
.bima-fleet .ship { fill: var(--ink); }
.bima-fleet li.done { opacity: .35; }
.bima-fleet li.over { color: var(--error); }
.bima-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const FLEET_HEIGHT = 24;
const UNFIT = '行と列の数は合っていますが、最初から開いている船の形と合いません';
const LEGEND = 'マスを押すたびに、空き → 水 → 船 の順に変わります';

// 船の形（ひとマスの中。0〜1 の座標）。端は「右へ続く」形を回して使う
const PATHS = {
    single: 'M0.5 0.2 A0.3 0.3 0 1 0 0.5 0.8 A0.3 0.3 0 1 0 0.5 0.2 Z',
    cap: 'M1 0.2 H0.5 A0.3 0.3 0 0 0 0.5 0.8 H1 Z',
    mid: 'M0 0.2 H1 V0.8 H0 Z',
    square: 'M0.2 0.2 H0.8 V0.8 H0.2 Z'
};
// 端が「右へ続く」形からの回転（度）：左の端 0・上の端（下へ続く）90・右の端（左へ続く）180・下の端（上へ続く）270
const CAP_ANGLE = { [G_LEFT]: 0, [G_TOP]: 90, [G_RIGHT]: 180, [G_BOTTOM]: 270 };

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('bimaru', CSS);
    const { size, rows, cols, givens } = puzzle;
    const n = size * size;
    let state = initial;
    let decoration = {};
    let selected = -1;
    let prevMarks = null;
    let wasSolved = false;
    const W = size + 1;

    const root = el('div', { class: 'bima' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${W + 0.1} ${W + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    // 艦隊の一覧：長さごとの船の絵と、残りの数
    const counts = fleetCounts(puzzle.fleet);
    const fleetList = el('ul', { class: 'bima-fleet', 'aria-label': '艦隊' });
    const fleetRows = [];
    for (let length = counts.length - 1; length >= 1; length--) {
        if (!counts[length]) continue;
        const picture = svg('svg', { viewBox: `0 0 ${length} 1`, width: length * 14, height: 14, 'aria-hidden': 'true' });
        for (let k = 0; k < length; k++) {
            const d = length === 1 ? PATHS.single : k === 0 || k === length - 1 ? PATHS.cap : PATHS.mid;
            const turn = length > 1 && k === length - 1 ? ' rotate(180 0.5 0.5)' : '';
            const piece = svg('g', { transform: `translate(${k} 0)${turn}` });
            piece.append(svg('path', { class: 'ship', d }));
            picture.append(piece);
        }
        const count = el('span');
        const item = el('li', {}, [picture, count]);
        fleetList.append(item);
        fleetRows.push({ length, item, count });
    }
    root.append(fleetList);
    const note = el('p', { class: 'bima-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const waves = [];
    const ships = [];
    const groups = [];
    const bangs = [];
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const fixed = givens[i] > 0;
        const rect = svg('rect', { class: `cell${fixed ? ' fixed' : ''}`, x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        const wave = svg('path', { class: `wave${givens[i] === G_WATER ? ' fixed-wave' : ''}`, d: `M${x + 0.25} ${y + 0.52} q0.125 -0.17 0.25 0 t0.25 0`, 'vector-effect': 'non-scaling-stroke' });
        const ship = svg('path', { class: `ship${fixed ? ' fixed-ship' : ''}`, d: PATHS.single });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.24 });
        bang.textContent = '！';
        const group = svg('g', {});
        group.append(ship);
        board.append(rect, wave, group, bang);
        rects.push(rect); waves.push(wave); ships.push(ship); groups.push(group); bangs.push(bang);
    }
    // 行・列の数（右と下）
    const rowClues = [];
    const colClues = [];
    const mkClue = (x, y, value) => {
        const text = svg('text', { class: 'clue', x: x + 0.5, y: y + 0.53, 'font-size': size >= 10 ? 0.52 : 0.58 });
        text.textContent = String(value);
        const line = svg('line', { class: 'clue-line', x1: x + 0.32, x2: x + 0.68, y1: y + 0.88, y2: y + 0.88, 'vector-effect': 'non-scaling-stroke' });
        const over = svg('circle', { class: 'clue-over', cx: x + 0.5, cy: y + 0.5, r: 0.4, 'vector-effect': 'non-scaling-stroke' });
        board.append(text, line, over);
        return { text, line, over };
    };
    for (let r = 0; r < size; r++) rowClues.push(mkClue(size, r, rows[r]));
    for (let c = 0; c < size; c++) colClues.push(mkClue(c, size, cols[c]));

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = FLEET_HEIGHT + 8 + (readOnly ? 0 : NOTE_HEIGHT + 8);
        const px = Math.max(16, Math.min((width - 4) / (W + 0.1), (height - extra - 4) / (W + 0.1), 56));
        board.setAttribute('width', Math.floor(px * (W + 0.1)));
        board.setAttribute('height', Math.floor(px * (W + 0.1)));
        note.style.width = `${Math.min(width - 4, Math.max(px * W, 300))}px`;
    });

    // 船のマスの形：{ d, angle }
    const shapeOf = (i, info) => {
        const r = Math.floor(i / size);
        const c = i % size;
        const isShip = (k) => info.ship[k] === 1;
        const at = (rr, cc) => rr >= 0 && cc >= 0 && rr < size && cc < size && info.ship[rr * size + cc] === 1;
        let piece = givens[i] >= G_SINGLE ? givens[i] : pieceAt(isShip, size, r, c);
        if (givens[i] >= G_SINGLE && givens[i] !== G_MID && givens[i] !== G_SINGLE) piece = givens[i];
        if (piece === G_SINGLE) return { d: PATHS.single, angle: 0 };
        if (piece === G_MID) {
            if (at(r, c - 1) || at(r, c + 1)) return { d: PATHS.mid, angle: 0 };
            if (at(r - 1, c) || at(r + 1, c)) return { d: PATHS.mid, angle: 90 };
            return { d: PATHS.square, angle: 0 };
        }
        if (piece in CAP_ANGLE) return { d: PATHS.cap, angle: CAP_ANGLE[piece] };
        return { d: PATHS.square, angle: 0 };
    };

    const paint = () => {
        const marks = state.marks;
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const info = analyze(puzzle, marks);
        for (let i = 0; i < n; i++) {
            const isShip = info.ship[i] === 1;
            const water = info.water[i] === 1;
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            waves[i].style.display = water ? '' : 'none';
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            groups[i].style.display = isShip ? '' : 'none';
            if (isShip) {
                const shape = shapeOf(i, info);
                const x = i % size;
                const y = Math.floor(i / size);
                ships[i].setAttribute('d', shape.d);
                groups[i].setAttribute('transform', `translate(${x} ${y})${shape.angle ? ` rotate(${shape.angle} 0.5 0.5)` : ''}`);
            }
            const label = `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${givens[i] > 0 ? (water ? '水（ヒント）' : '船（ヒント）') : ['空き', '水', '船'][marks[i]]}`;
            rects[i].setAttribute('aria-label', label);
        }
        const setClue = (clue, count, target) => {
            clue.text.classList.toggle('done', count === target);
            clue.line.style.display = count === target ? '' : 'none';
            clue.over.style.display = count > target ? '' : 'none';
        };
        for (let k = 0; k < size; k++) { setClue(rowClues[k], info.rowCount[k], rows[k]); setClue(colClues[k], info.colCount[k], cols[k]); }
        const solvedNow = Boolean(decoration.solved);
        // 解けた盤は、水の印がなくても、全部見つけたことにする
        const found = solvedNow || info.solved ? counts : foundShips(puzzle, marks);
        for (const { length, item, count } of fleetRows) {
            const left = counts[length] - found[length];
            count.textContent = left < 0 ? `${-left}多い` : `あと${left}`;
            item.classList.toggle('done', left === 0);
            item.classList.toggle('over', left < 0);
            item.setAttribute('aria-label', `${SHIP_NAMES[length] ?? '船'}（${length}マス） ${count.textContent}`);
        }
        if (prevMarks) for (let i = 0; i < n; i++) if (prevMarks[i] !== marks[i] && marks[i] === 2) Motion.popIn(ships[i], { duration: 200 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevMarks = marks.slice();
        root.classList.toggle('solved', solvedNow);
    };

    const next = (cell) => (state.marks[cell] + 1) % 3;
    const locked = (cell) => readOnly || decoration.solved || cell < 0 || givens[cell] > 0;
    const set = (cell, value) => {
        if (locked(cell)) return;
        onInput({ type: 'mark', cell, value });
    };

    // 離したときに確定する。押している間は、入る形を薄く見せる（別のマスで離す・取り消し・2本目の指では入れない）
    let press = null; // { pointer, cell, target, over }
    const ghost = svg('g', { class: 'ghost' });
    board.append(ghost);
    const ghostShape = (value, x, y) => {
        if (value === 1) return [svg('path', { d: `M${x + 0.25} ${y + 0.52}q0.125 -0.17 0.25 0t0.25 0`, style: 'fill: none; stroke: var(--accent-strong); stroke-width: 0.08; stroke-linecap: round' })];
        return value === 2 ? [svg('circle', { cx: x + 0.5, cy: y + 0.5, r: 0.34, style: 'fill: var(--ink)' })] : [];
    };
    const showGhost = () => {
        if (!press?.over || locked(press.cell)) return ghost.replaceChildren();
        const [x, y] = [Number(press.target.getAttribute('x')), Number(press.target.getAttribute('y'))];
        const base = svg('rect', { class: 'ghost-base', x: x + 0.08, y: y + 0.08, width: 0.84, height: 0.84 });
        const shape = svg('g', { class: 'ghost-mark' });
        shape.append(...ghostShape(next(press.cell), x, y));
        ghost.replaceChildren(base, shape);
    };
    const inside = (event) => {
        const r = press.target.getBoundingClientRect();
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
    };
    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || press) return;
        const target = event.target;
        if (target.dataset?.cell === undefined) return;
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        press = { pointer: event.pointerId, cell: Number(target.dataset.cell), target, over: true };
        showGhost();
    });
    board.addEventListener('pointermove', (event) => {
        if (!press || event.pointerId !== press.pointer) return;
        const over = inside(event);
        if (over === press.over) return;
        press.over = over;
        showGhost();
    });
    board.addEventListener('pointerup', (event) => {
        if (!press || event.pointerId !== press.pointer) return;
        const { cell } = press;
        const over = inside(event);
        press = null;
        showGhost();
        if (!over) return;
        selected = cell;
        set(cell, next(cell));
        paint();
    });
    board.addEventListener('pointercancel', (event) => {
        if (!press || event.pointerId !== press.pointer) return;
        press = null;
        showGhost();
    });

    paint();
    return {
        update(nextState, options = {}) {
            state = nextState;
            decoration = options;
            if (options.highlight?.length) selected = options.highlight[0];
            if (options.errors?.length) {
                note.textContent = `！のマスは、いまの時点でまちがいです（${errorReason(puzzle, state)}）`;
            } else {
                // 数が合ってまちがいもないのに完成しないのは、ヒントの船の形が合わないときだけ（艦隊の食い違いは、まちがいに出る）
                const info = analyze(puzzle, state.marks);
                const linesOk = info.rowCount.every((c, k) => c === rows[k]) && info.colCount.every((c, k) => c === cols[k]);
                note.textContent = linesOk && !info.solved ? UNFIT : LEGEND;
            }
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
