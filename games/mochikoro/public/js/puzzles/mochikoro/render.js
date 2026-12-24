/**
 * もちころの画面
 * マスを押すかなぞると、下の「塗る」「・」で選んだ印を付ける（なぞったマスをまとめて。数字のマスは飛ばす）
 * 最初のマスがすでに同じ印なら、なぞったマスの印を消す。指を離したときに1つの入力として送る
 * なぞりは、押した位置から DRAG_REACH より動くまで始めない（マスの境の近くを押しても、隣を塗らない）
 * 大きさどおりに閉じたモチの数字は薄くする。ヒントは、決まるマスを実線、理由のマス（{ k: 'basis', i }）を点線で囲む
 */

import { injectStyle, el, observeSize, cellAt, cellsBetween } from '../common/dom.js';
import { neighborsOf, isRectangle, WALL, DOT, EMPTY, INPUT_VERSION } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.mck { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.mck-cells { display: grid; grid-template-columns: repeat(var(--w), var(--cell)); grid-template-rows: repeat(var(--h), var(--cell));
  box-sizing: content-box; border: 2px solid var(--ink); touch-action: none; background: var(--cell-bg); cursor: pointer; }
.mck-cell { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); position: relative; display: flex; align-items: center; justify-content: center;
  font-size: calc(var(--cell) * .58); font-weight: 800; color: var(--ink); font-variant-numeric: tabular-nums; line-height: 1; }
.mck-cell.last-c { border-right: none; }
.mck-cell.last-r { border-bottom: none; }
.mck-cell.wall { background: var(--ink-soft); }
.mck-cell.dot::after { content: ''; width: 22%; height: 22%; border-radius: 50%; background: var(--accent); }
.mck-cell.done { color: var(--ink-faint); }
.mck-cell.error { color: var(--error); }
.mck-cell.error.wall { background: var(--error); }
.mck-cell.error.dot::after { background: var(--error); }
.mck-cell.preview { box-shadow: inset 0 0 0 2px var(--accent); }
.mck-cell.recommended { box-shadow: inset 0 0 0 3px var(--hint); background: var(--hint-fill); }
.mck-cell.basis::before { content: ''; position: absolute; inset: 1px; border: 2px dashed var(--hint); pointer-events: none; }
.mck-cell.wall.basis::before { border-color: #ffc46b; }
.mck-cell.wall.recommended { background: var(--ink-soft); box-shadow: inset 0 0 0 3px var(--hint), inset 0 0 0 5px var(--cell-bg); }
.mck.solved .mck-cells { border-color: var(--accent-strong); }
.mck.solved .mck-cell { border-color: transparent; }
.mck.solved .mck-cell.wall { background: var(--accent-strong); }
.mck.solved .mck-cell.dot::after { display: none; }
.mck-tools { display: flex; gap: 8px; }
.mck-tools button { min-width: 88px; min-height: 40px; }
.mck-tools .tool-icon { display: inline-block; width: 14px; height: 14px; margin-right: 6px; vertical-align: -2px; }
.mck-tools .tool-wall { background: currentColor; border-radius: 2px; }
.mck-tools .tool-dot { width: 8px; height: 8px; margin: 0 9px 1px 3px; border-radius: 50%; background: currentColor; vertical-align: 1px; }
`;

const DRAG_REACH = 0.4; // 押した位置からこれより動くまでは、なぞりにしない（マスの大きさを1として）
const TOOLS_HEIGHT = 50; // 「塗る」「・」の行と、その上の隙間

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('mochikoro', CSS);
    const { width: w, height: h, numbers } = puzzle;
    const nb = neighborsOf(w, h);
    let state = initial;
    let decoration = {};
    let mode = WALL;
    let stroke = null; // なぞっている途中 { start, cells, value, at, dragging }
    let wasSolved = false;

    const cells = numbers.map((n, i) => {
        const classes = ['mck-cell'];
        if (i % w === w - 1) classes.push('last-c');
        if (Math.floor(i / w) === h - 1) classes.push('last-r');
        return el('div', { class: classes.join(' '), 'data-cell': i, text: n ? String(n) : '' });
    });
    const cellsEl = el('div', { class: 'mck-cells', role: 'grid', 'aria-label': '盤面' }, cells);
    const wallButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'true', 'data-tool': 'wall' }, [el('span', { class: 'tool-icon tool-wall' }), '塗る']);
    const dotButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'dot' }, [el('span', { class: 'tool-icon tool-dot' }), '・を付ける']);
    const tools = el('div', { class: 'mck-tools' }, [wallButton, dotButton]);
    const root = el('div', { class: 'mck' }, [cellsEl, tools]);
    root.style.setProperty('--w', w);
    root.style.setProperty('--h', h);
    container.replaceChildren(root);

    const setMode = (next) => {
        mode = next;
        wallButton.setAttribute('aria-pressed', String(mode === WALL));
        dotButton.setAttribute('aria-pressed', String(mode === DOT));
    };
    wallButton.addEventListener('click', () => setMode(WALL));
    dotButton.addEventListener('click', () => setMode(DOT));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const cell = Math.max(16, Math.floor(Math.min((width - 8) / w, (height - (readOnly ? 0 : TOOLS_HEIGHT) - 8) / h, 56)));
        root.style.setProperty('--cell', `${cell}px`);
    });

    // 大きさどおりに閉じたモチ（数字1つ・「・」と数字だけで大きさがそろった長方形で、まわりがすべて黒か盤の外）の数字のマス
    const doneNumbers = (shown) => {
        const done = new Set();
        numbers.forEach((n, start) => {
            if (!n) return;
            const seen = new Set([start]);
            const stack = [start];
            let closed = true;
            let count = 0;
            while (stack.length && closed) {
                const cell = stack.pop();
                count++;
                for (const next of nb[cell]) {
                    if (seen.has(next)) continue;
                    if (numbers[next] || shown[next] === DOT) {
                        seen.add(next);
                        stack.push(next);
                    } else if (shown[next] !== WALL) closed = false;
                }
            }
            if (closed && count === n && [...seen].filter(cell => numbers[cell]).length === 1 && isRectangle(w, [...seen])) done.add(start);
        });
        return done;
    };

    // なぞりで実際に書くマス（別の印は書き換えない・消さない）
    const targets = () => {
        const from = state.cells[stroke.start];
        return stroke.cells.filter(cell => cell === stroke.start || state.cells[cell] === (stroke.value === EMPTY ? from : EMPTY));
    };

    const paint = () => {
        const shown = state.cells.slice();
        if (stroke) targets().forEach(cell => { shown[cell] = stroke.value; });
        const highlight = new Set(decoration.highlight ?? []);
        const basis = new Set((decoration.highlight ?? []).filter(x => x?.k === 'basis').map(x => x.i));
        const errors = new Set(decoration.errors ?? []);
        const preview = new Set(stroke ? targets() : []);
        const done = doneNumbers(shown);
        cells.forEach((node, i) => {
            node.classList.toggle('wall', !numbers[i] && shown[i] === WALL);
            node.classList.toggle('dot', !numbers[i] && shown[i] === DOT);
            node.classList.toggle('done', done.has(i));
            node.classList.toggle('error', errors.has(i));
            node.classList.toggle('preview', preview.has(i));
            node.classList.toggle('recommended', highlight.has(i));
            node.classList.toggle('basis', basis.has(i));
        });
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    const cellFrom = (event, clamp) => {
        const rect = cellsEl.getBoundingClientRect();
        const x = clamp ? Math.min(rect.right - 1, Math.max(rect.left + 1, event.clientX)) : event.clientX;
        const y = clamp ? Math.min(rect.bottom - 1, Math.max(rect.top + 1, event.clientY)) : event.clientY;
        return cellAt(rect, w, h, x, y);
    };
    // 指の位置（マスの大きさを1、盤の左上を 0, 0。盤の外は、端のマスの中にする）
    const positionOf = (event) => {
        const rect = cellsEl.getBoundingClientRect();
        const inside = (value, n) => Math.min(n - 0.01, Math.max(0.01, value));
        return [inside((event.clientX - rect.left) / rect.width * w, w), inside((event.clientY - rect.top) / rect.height * h, h)];
    };
    const onDown = (event) => {
        if (readOnly || decoration.solved || event.button > 0 || stroke) return;
        const cell = cellFrom(event, false);
        if (cell < 0) return;
        event.preventDefault();
        cellsEl.setPointerCapture?.(event.pointerId);
        stroke = { pointer: event.pointerId, start: numbers[cell] ? -1 : cell, cells: numbers[cell] ? [] : [cell], value: !numbers[cell] && state.cells[cell] === mode ? EMPTY : mode, at: positionOf(event) };
        paint();
    };
    const onMove = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても抜けないように、前の位置からの間で通ったマスを順にたどる（まとめて届く途中の位置も使う）
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const at = positionOf(point);
            if (!stroke.dragging && Math.hypot(at[0] - stroke.at[0], at[1] - stroke.at[1]) < DRAG_REACH) continue;
            stroke.dragging = true;
            for (const [x, y] of cellsBetween(...stroke.at, ...at)) {
                const cell = y * w + x;
                if (numbers[cell] || stroke.cells.includes(cell)) continue;
                stroke.cells.push(cell);
                changed = true;
            }
            stroke.at = at;
        }
        if (changed) paint();
    };
    const onUp = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const strokeList = targets();
        const { value } = stroke;
        stroke = null;
        paint();
        if (strokeList.length) onInput({ cells: strokeList, value, v: INPUT_VERSION });
    };
    cellsEl.addEventListener('pointerdown', onDown);
    cellsEl.addEventListener('pointermove', onMove);
    cellsEl.addEventListener('pointerup', onUp);
    // ブラウザに取り消されたなぞりは、何も入れずに捨てる
    cellsEl.addEventListener('pointercancel', (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        stroke = null;
        paint();
    });
    if (readOnly) tools.hidden = true;

    paint();
    return {
        update(next, options = {}) {
            const prev = state;
            state = next;
            decoration = options;
            paint();
            // 新しく塗ったマスは軽くはねて現れ、「・」はふわっと出る（なぞったときは少しずつずらす）
            let order = 0;
            next.cells.forEach((value, i) => {
                if (numbers[i] || value === prev.cells[i] || value === EMPTY) return;
                const delay = Math.min(order++ * 15, 150);
                if (value === WALL) Motion.popIn(cells[i], { duration: 220, delay });
                else if (value === DOT) Motion.fadeIn(cells[i], { duration: 180, delay });
            });
            // 解けた瞬間だけ、盤を軽く目立たせる
            const solvedNow = Boolean(options.solved);
            if (solvedNow && !wasSolved) Motion.pulse(cellsEl, { duration: 400, scale: 1.02 });
            wasSolved = solvedNow;
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
