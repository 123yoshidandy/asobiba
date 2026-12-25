/**
 * どうくつ見通しの画面
 * マスを押すかなぞると、下の「岩」「・」で選んだ印を付ける（なぞったマスをまとめて。数字のマスは飛ばす）
 * 最初のマスがすでに同じ印なら、なぞったマスの印を消す。指を離したときに1つの入力として送る
 * 両端まで岩で閉じて数がそろった数字は薄くする。数字を押すと、今見通せるマス数（洞窟と分かった数/数字）を道具の横に出す
 */

import { injectStyle, el, observeSize, cellAt, cellsBetween } from '../common/dom.js';
import { sight, WALL, DOT, EMPTY, OPEN, ROCK, UNKNOWN } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.cav { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.cav-cells { display: grid; grid-template-columns: repeat(var(--w), var(--cell)); grid-template-rows: repeat(var(--h), var(--cell));
  box-sizing: content-box; border: 2px solid var(--ink); touch-action: none; background: var(--cell-bg); cursor: pointer; }
.cav-cell { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); position: relative; display: flex; align-items: center; justify-content: center;
  font-size: calc(var(--cell) * .58); font-weight: 800; color: var(--ink); font-variant-numeric: tabular-nums; line-height: 1; }
.cav-cell.last-c { border-right: none; }
.cav-cell.last-r { border-bottom: none; }
.cav-cell.wall { background: var(--ink-soft); }
.cav-cell.dot::after { content: ''; width: 22%; height: 22%; border-radius: 50%; background: var(--accent); }
.cav-cell.done { color: var(--ink-faint); }
.cav-cell.error { color: var(--error); }
.cav-cell.error.wall { background: var(--error); }
.cav-cell.error.dot::after { background: var(--error); }
.cav-cell.preview { box-shadow: inset 0 0 0 2px var(--accent); }
.cav-cell.recommended { box-shadow: inset 0 0 0 3px var(--hint); }
.cav-cell.wall.recommended { box-shadow: inset 0 0 0 3px var(--hint), inset 0 0 0 5px var(--cell-bg); }
.cav-cell.why { outline: 2px dashed var(--hint); outline-offset: -4px; }
.cav.solved .cav-cells { border-color: var(--accent-strong); }
.cav.solved .cav-cell { border-color: transparent; }
.cav.solved .cav-cell.wall { background: var(--accent-strong); }
.cav.solved .cav-cell.dot::after { display: none; }
.cav-cell.preview.erase { box-shadow: none; outline: 2px dashed var(--accent); outline-offset: -3px; }
.cav-tools { display: flex; gap: 8px; position: relative; }
.cav-count { position: absolute; left: 100%; top: 0; bottom: 0; margin-left: 8px; display: flex; align-items: center; font-weight: 700; font-size: 15px; white-space: nowrap; color: var(--accent-strong); font-variant-numeric: tabular-nums; pointer-events: none; }
.cav-tools button { min-width: 88px; min-height: 40px; }
.cav-tools .tool-icon { display: inline-block; width: 14px; height: 14px; margin-right: 6px; vertical-align: -2px; }
.cav-tools .tool-wall { background: currentColor; border-radius: 2px; }
.cav-tools .tool-dot { width: 8px; height: 8px; margin: 0 9px 1px 3px; border-radius: 50%; background: currentColor; vertical-align: 1px; }
`;

const TOOLS_HEIGHT = 50; // 「塗る」「・」の行と、その上の隙間

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('cave-walls', CSS);
    const { width: w, height: h, numbers } = puzzle;
    let state = initial;
    let decoration = {};
    let mode = WALL;
    let stroke = null; // なぞっている途中 { cells, value }
    let wasSolved = false;
    let probe = -1; // 見通せる数を出す数字のマス（最後に押した・なぞった数字）

    const cells = numbers.map((n, i) => {
        const classes = ['cav-cell'];
        if (i % w === w - 1) classes.push('last-c');
        if (Math.floor(i / w) === h - 1) classes.push('last-r');
        return el('div', { class: classes.join(' '), 'data-cell': i, text: n ? String(n) : '' });
    });
    const cellsEl = el('div', { class: 'cav-cells', role: 'grid', 'aria-label': '盤面' }, cells);
    const wallButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'true', 'data-tool': 'wall' }, [el('span', { class: 'tool-icon tool-wall' }), '岩']);
    const dotButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'dot' }, [el('span', { class: 'tool-icon tool-dot' }), '・（洞窟）']);
    const count = el('span', { class: 'cav-count', 'aria-live': 'polite' });
    const tools = el('div', { class: 'cav-tools' }, [wallButton, dotButton, count]);
    const root = el('div', { class: 'cav' }, [cellsEl, tools]);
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

    const gridOf = (shown) => shown.map((v, i) => (numbers[i] || v === DOT ? OPEN : v === WALL ? ROCK : UNKNOWN));

    // 数字の見通しが、洞窟と分かったマスだけでそろい、これ以上のびない数字
    const doneNumbers = (grid) => new Set(numbers.flatMap((n, i) => {
        if (!n) return [];
        const { known, max } = sight(puzzle, grid, i);
        return known === n && max === n ? [i] : [];
    }));

    const probeText = (grid) => (probe >= 0 && numbers[probe] ? `${sight(puzzle, grid, probe).known}/${numbers[probe]}` : '');

    // なぞりで実際に書くマス（別の印は書き換えない・消さない）
    const targets = () => {
        const from = state.cells[stroke.start];
        return stroke.cells.filter(cell => cell === stroke.start || state.cells[cell] === (stroke.value === EMPTY ? from : EMPTY));
    };

    const paint = () => {
        const shown = state.cells.slice();
        if (stroke) targets().forEach(cell => { shown[cell] = stroke.value; });
        // 理由になるマス（{ why }）は、破線で区別する
        const highlight = new Set(decoration.highlight ?? []);
        const why = new Set((decoration.highlight ?? []).flatMap(x => (typeof x === 'number' ? [] : [x.why])));
        const errors = new Set(decoration.errors ?? []);
        const preview = new Set(stroke ? targets() : []);
        const grid = gridOf(shown);
        const done = doneNumbers(grid);
        count.textContent = probeText(grid);
        cells.forEach((node, i) => {
            node.classList.toggle('wall', !numbers[i] && shown[i] === WALL);
            node.classList.toggle('dot', !numbers[i] && shown[i] === DOT);
            node.classList.toggle('done', done.has(i));
            node.classList.toggle('error', errors.has(i));
            node.classList.toggle('preview', preview.has(i));
            node.classList.toggle('erase', preview.has(i) && stroke.value === EMPTY);
            node.classList.toggle('recommended', highlight.has(i) || why.has(i));
            node.classList.toggle('why', why.has(i));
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
        stroke = { pointer: event.pointerId, start: numbers[cell] ? -1 : cell, cells: numbers[cell] ? [] : [cell], value: !numbers[cell] && state.cells[cell] === mode ? EMPTY : mode, path: [cell], at: positionOf(event) };
        if (numbers[cell]) probe = cell;
        paint();
    };
    const onMove = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        // 速くなぞっても抜けないように、前の位置からの間で通ったマスを順にたどる（まとめて届く途中の位置も使う）
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const at = positionOf(point);
            for (const [x, y] of cellsBetween(...stroke.at, ...at)) {
                const cell = y * w + x;
                if (cell === stroke.path.at(-1)) continue;
                // 直前のマスに戻ったら、最後のマスを外す
                if (cell === stroke.path.at(-2)) {
                    const gone = stroke.path.pop();
                    if (!stroke.path.includes(gone)) stroke.cells = stroke.cells.filter(c => c !== gone);
                } else {
                    stroke.path.push(cell);
                    if (!numbers[cell] && !stroke.cells.includes(cell)) stroke.cells.push(cell);
                }
                if (numbers[cell]) probe = cell;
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
        if (strokeList.length) onInput({ cells: strokeList, value });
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
