/**
 * LITS の画面
 * マスを押すかなぞると、下の「塗る」「印」で選んだもの（印は塗らない目印の小さな円）を付ける。同じもののマスから始めると、消す
 * 押した位置から DRAG_REACH より動くまでは、始めのマスを押したままとする（境の近くを押しても、隣まで塗らない）
 * なぞりは、空きのマスと、始めのマスと同じ状態のマスだけを変える（塗りと印を、通りすがりに上書きしない）。指を離したときに1つの入力として送る
 * 領域は、色（うすい5色）と太い線で分ける。色だけで区別しない：塗るは黒の塗りつぶし、印は円、まちがいは赤い破線の枠と「！」、ヒントは太い枠
 * ヒントは、塗るマスの枠のほかに、理由にする領域の外周を太く（隣の領域は、うすく）示す
 * 4マスの形がそろった領域には、その形の文字（L・I・T・S）を1つ出し、塗ったマスを形ごとの色にする（色覚の違いでも見分けやすい Okabe-Ito の橙・水色・緑・赤紫。形が未完成の塗りは灰色）
 * 塗ったマスの上にも、領域の境の太い線は残る（線は塗りより上に描く。灰色・形の色のどれの上でも読める濃さ）
 */

import { injectStyle, el, svg, observeSize, cellsBetween } from '../common/dom.js';
import { judge, colorRegions, SHAPES, EMPTY, SHADE, MARK } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.lits { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.lits svg { display: block; touch-action: none; cursor: pointer; }
.lits .cell { fill: var(--cell-bg); stroke: var(--ink-faint); stroke-width: 1; }
.lits .cell.c0 { fill: color-mix(in srgb, #e76f51 24%, var(--cell-bg)); }
.lits .cell.c1 { fill: color-mix(in srgb, #2a9d8f 26%, var(--cell-bg)); }
.lits .cell.c2 { fill: color-mix(in srgb, #e9c46a 40%, var(--cell-bg)); }
.lits .cell.c3 { fill: color-mix(in srgb, #5a78c8 24%, var(--cell-bg)); }
.lits .cell.c4 { fill: color-mix(in srgb, #a266b4 24%, var(--cell-bg)); }
.lits .cell.shaded { fill: #8d94a3; }
.lits .cell.shaded.sh0 { fill: #e69f00; }
.lits .cell.shaded.sh1 { fill: #56b4e9; }
.lits .cell.shaded.sh2 { fill: #009e73; }
.lits .cell.shaded.sh3 { fill: #cc79a7; }
.lits .cell.selected { stroke: var(--accent); stroke-width: 3.4; }
.lits .cell.recommended { stroke: var(--hint); stroke-width: 3.6; fill: var(--hint-fill); }
.lits .cell.shaded.recommended { fill: #8d94a3; }
.lits .cell.shaded.recommended.sh0 { fill: #e69f00; }
.lits .cell.shaded.recommended.sh1 { fill: #56b4e9; }
.lits .cell.shaded.recommended.sh2 { fill: #009e73; }
.lits .cell.shaded.recommended.sh3 { fill: #cc79a7; }
.lits .cell.error { stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; }
.lits rect { transform-box: fill-box; transform-origin: center; }
.lits .borders { fill: none; stroke: var(--ink); stroke-width: 3; stroke-linecap: square; pointer-events: none; }
.lits .focus, .lits .near { fill: none; stroke: var(--hint); stroke-linecap: round; pointer-events: none; }
.lits .focus { stroke-width: 5; }
.lits .near { stroke-width: 4; stroke-dasharray: 2 6; opacity: .75; }
.lits .cell.preview { stroke: var(--accent); stroke-width: 2.4; }
.lits-tools { display: flex; gap: 8px; }
.lits-tools button { min-width: 88px; min-height: 40px; }
.lits-tools .tool-icon { display: inline-block; width: 14px; height: 14px; margin-right: 6px; vertical-align: -2px; }
.lits-tools .tool-shade { background: currentColor; border-radius: 2px; }
.lits-tools .tool-mark { border: 2.5px solid currentColor; border-radius: 50%; }
.lits .ring { fill: none; stroke: var(--accent-strong); stroke-width: 2.4; pointer-events: none; }
.lits .bang { fill: var(--error); font-weight: 800; text-anchor: middle; pointer-events: none; }
.lits .letter { fill: var(--ink); font-weight: 800; text-anchor: middle; pointer-events: none; opacity: .9; }
.lits-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
`;

const NOTE_HEIGHT = 36;
const TOOLS_HEIGHT = 48; // 「塗る」「印」の行と、その上の隙間
const LEGEND = 'マスを押すかなぞると、下で選んだほうを付けます。同じもののマスから始めると、消します';
const PALETTE = 5;
const DRAG_REACH = 0.4; // 押した位置からこれより動くまでは、なぞりにしない（マスの大きさを1として）

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('lits', CSS);
    const { size, regions } = puzzle;
    const n = size * size;
    const colors = colorRegions(puzzle, PALETTE);
    let state = initial;
    let decoration = {};
    let selected = -1;
    let mode = SHADE;
    let stroke = null; // なぞっている途中 { cells, value, from（始めのマスの、なぞる前の状態）, dragging, at }
    let prevMarks = null;
    let wasSolved = false;

    const root = el('div', { class: 'lits' });
    const board = svg('svg', { viewBox: `-0.05 -0.05 ${size + 0.1} ${size + 0.1}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const toolButton = (value, icon, label) => el('button', { type: 'button', class: 'tool', 'aria-pressed': String(value === mode), 'data-tool': icon }, [el('span', { class: `tool-icon tool-${icon}` }), label]);
    const tools = [[SHADE, toolButton(SHADE, 'shade', '塗る')], [MARK, toolButton(MARK, 'mark', '印')]];
    for (const [value, button] of tools) {
        button.addEventListener('click', () => {
            mode = value;
            tools.forEach(([v, b]) => b.setAttribute('aria-pressed', String(v === mode)));
        });
    }
    if (!readOnly) root.append(el('div', { class: 'lits-tools' }, tools.map(([, b]) => b)));
    const note = el('p', { class: 'lits-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    const rects = [];
    const rings = [];
    const bangs = [];
    const letters = new Map();
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const rect = svg('rect', { class: `cell c${colors[regions[i]]}`, x, y, width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        rects.push(rect);
    }
    // 領域の境の太い線（盤のふちも）
    let d = '';
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        if (x === 0) d += `M${x} ${y}V${y + 1}`;
        if (y === 0) d += `M${x} ${y}H${x + 1}`;
        if (x === size - 1 || regions[i] !== regions[i + 1]) d += `M${x + 1} ${y}V${y + 1}`;
        if (y === size - 1 || regions[i] !== regions[i + size]) d += `M${x} ${y + 1}H${x + 1}`;
    }
    board.append(svg('path', { class: 'borders', d, 'vector-effect': 'non-scaling-stroke' }));
    // ヒントの枠：領域の外周の線
    const count = Math.max(...regions) + 1;
    const outlineOf = (r) => {
        let path = '';
        for (let i = 0; i < n; i++) {
            if (regions[i] !== r) continue;
            const x = i % size;
            const y = Math.floor(i / size);
            if (x === 0 || regions[i - 1] !== r) path += `M${x} ${y}V${y + 1}`;
            if (x === size - 1 || regions[i + 1] !== r) path += `M${x + 1} ${y}V${y + 1}`;
            if (y === 0 || regions[i - size] !== r) path += `M${x} ${y}H${x + 1}`;
            if (y === size - 1 || regions[i + size] !== r) path += `M${x} ${y + 1}H${x + 1}`;
        }
        return path;
    };
    const near = svg('path', { class: 'near', 'vector-effect': 'non-scaling-stroke' });
    const focus = svg('path', { class: 'focus', 'vector-effect': 'non-scaling-stroke' });
    board.append(near, focus);
    for (let i = 0; i < n; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        const ring = svg('circle', { class: 'ring', cx: x + 0.5, cy: y + 0.5, r: 0.15, 'vector-effect': 'non-scaling-stroke' });
        const bang = svg('text', { class: 'bang', x: x + 0.84, y: y + 0.17, 'font-size': 0.24 });
        bang.textContent = '！';
        board.append(ring, bang);
        rings.push(ring);
        bangs.push(bang);
    }
    // 形の文字：領域ごとに1つ。そろった4マスのうち、いちばん小さい番号のマスに出す（場所は paint で決める）
    for (let r = 0; r < count; r++) {
        const text = svg('text', { class: 'letter', 'font-size': 0.5 });
        text.style.display = 'none';
        board.append(text);
        letters.set(r, text);
    }

    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : NOTE_HEIGHT + 8 + TOOLS_HEIGHT;
        const px = Math.max(16, Math.min((width - 4) / (size + 0.1), (height - extra - 4) / (size + 0.1), 62));
        board.setAttribute('width', Math.floor(px * (size + 0.1)));
        board.setAttribute('height', Math.floor(px * (size + 0.1)));
        note.style.width = `${Math.min(width - 4, Math.max(px * size, 300))}px`;
    });

    const paint = () => {
        const marks = state.marks.slice();
        if (stroke) stroke.cells.forEach(cell => { marks[cell] = stroke.value; });
        const preview = new Set(stroke?.cells ?? []);
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const { regionShapes, reason } = judge(puzzle, { marks });
        for (let i = 0; i < n; i++) {
            const shaded = marks[i] === 1;
            rects[i].classList.toggle('shaded', shaded);
            const code = shaded ? regionShapes[regions[i]] : -1;
            for (let k = 0; k < SHAPES.length; k++) rects[i].classList.toggle(`sh${k}`, code === k);
            rects[i].classList.toggle('selected', i === selected && !lit.has(i));
            rects[i].classList.toggle('recommended', lit.has(i));
            rects[i].classList.toggle('preview', preview.has(i));
            rects[i].classList.toggle('error', errors.has(i));
            rings[i].style.display = marks[i] === 2 ? '' : 'none';
            bangs[i].style.display = errors.has(i) ? '' : 'none';
            rects[i].setAttribute('aria-label', `${Math.floor(i / size) + 1}行${(i % size) + 1}列 ${['空き', '塗る', '印（塗らない）'][marks[i]]}`);
        }
        for (const [r, text] of letters) {
            const code = regionShapes[r];
            text.style.display = code >= 0 ? '' : 'none';
            if (code < 0) continue;
            text.textContent = SHAPES[code];
            const at = marks.findIndex((m, i) => m === SHADE && regions[i] === r);
            text.setAttribute('x', (at % size) + 0.5);
            text.setAttribute('y', Math.floor(at / size) + 0.53);
        }
        let focusPath = '';
        let nearPath = '';
        for (let r = 0; r < count; r++) {
            if (lit.has(n + r)) focusPath += outlineOf(r);
            if (lit.has(n + count + r)) nearPath += outlineOf(r);
        }
        focus.setAttribute('d', focusPath);
        near.setAttribute('d', nearPath);
        note.textContent = errors.size && reason ? `！のマス：${reason}` : LEGEND;
        const solvedNow = Boolean(decoration.solved);
        if (prevMarks) for (let i = 0; i < n; i++) if (prevMarks[i] !== marks[i] && marks[i] === SHADE) Motion.popIn(rects[i], { duration: 200 });
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        prevMarks = marks.slice();
        root.classList.toggle('solved', solvedNow);
    };

    // 指の下のマス。clamp なら、盤の外に出ても、いちばん近いマスにする
    const cellFrom = (event, clamp) => {
        const rect = board.getBoundingClientRect();
        const unit = rect.width / (size + 0.1);
        let x = Math.floor((event.clientX - rect.left) / unit - 0.05);
        let y = Math.floor((event.clientY - rect.top) / unit - 0.05);
        if (clamp) {
            x = Math.min(size - 1, Math.max(0, x));
            y = Math.min(size - 1, Math.max(0, y));
        }
        return x >= 0 && x < size && y >= 0 && y < size ? y * size + x : -1;
    };
    // 指の位置（マスの大きさを1、盤の左上を 0, 0。盤の外は、端のマスの中にする）
    const positionOf = (event) => {
        const rect = board.getBoundingClientRect();
        const inside = (value, n) => Math.min(n - 0.01, Math.max(0.01, value));
        const unit = rect.width / (size + 0.1);
        return [inside((event.clientX - rect.left) / unit - 0.05, size), inside((event.clientY - rect.top) / unit - 0.05, size)];
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || stroke) return;
        const cell = cellFrom(event, false);
        if (cell < 0) return;
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        const from = state.marks[cell];
        selected = cell;
        stroke = { pointer: event.pointerId, cells: [cell], value: from === mode ? EMPTY : mode, from, dragging: false, at: positionOf(event) };
        paint();
    });
    board.addEventListener('pointermove', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても抜けないように、前の位置からの間で通ったマスを順にたどる（まとめて届く途中の位置も使う）
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const at = positionOf(point);
            // 動きが小さいうちは、隣のマスに入っても、始めのマスを押したままとする
            if (!stroke.dragging && Math.hypot(at[0] - stroke.at[0], at[1] - stroke.at[1]) < DRAG_REACH) continue;
            stroke.dragging = true;
            for (const [x, y] of cellsBetween(...stroke.at, ...at)) {
                const cell = y * size + x;
                const now = state.marks[cell];
                // 消すなぞりは、始めと同じものだけ。付けるなぞりは、空きと、始めと同じ状態のマスだけ
                if (stroke.cells.includes(cell) || now === stroke.value || (now !== stroke.from && (stroke.value === EMPTY || now !== EMPTY))) continue;
                selected = cell;
                stroke.cells.push(cell);
                changed = true;
            }
            stroke.at = at;
        }
        if (changed) paint();
    });
    const onUp = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const { cells, value } = stroke;
        stroke = null;
        onInput(cells.length === 1 ? { type: 'mark', cell: cells[0], value } : { type: 'mark', cells, value });
        paint();
    };
    board.addEventListener('pointerup', onUp);
    // ブラウザに取り消されたなぞりは、何も入れずに捨てる
    board.addEventListener('pointercancel', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        stroke = null;
        paint();
    });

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
