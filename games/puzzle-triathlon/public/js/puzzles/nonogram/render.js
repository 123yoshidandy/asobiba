// games/nonogram からコピーしたファイル。ここでは直さず、games/nonogram で直してから同期する
/**
 * お絵かきロジックの画面
 * マスを押すかなぞると、下の「塗る」「×」で選んだ印を付ける（なぞりは始めのマスから、大きく動いている向きの行か列に沿う）
 * 付けるなぞりは空きのマスだけ（と始めのマス）、始めのマスがすでに同じ印なら、同じ印のマスだけを消す。指を離したときに1つの入力として送る
 * なぞっている長さは、盤の左上に出す。2本目の指は使わず、ブラウザに取り消されたなぞりは捨てる
 */

import { injectStyle, el, observeSize, cellAt } from '../common/dom.js';
import { runsOf, matchesClue, colorRunsOf, colorOfValue, valueOfColor, FILLED, CROSS, EMPTY } from './logic.js';
import { aroundCells } from './mosaic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.nono { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.nono-board { display: grid; grid-template-columns: var(--row-clue-w) calc(var(--cell) * var(--w) + 4px); grid-template-rows: var(--col-clue-h) calc(var(--cell) * var(--h) + 4px); font-size: var(--clue-font); line-height: 1; }
.nono-cols { grid-column: 2; grid-row: 1; padding: 0 2px; display: grid; grid-template-columns: repeat(var(--w), var(--cell)); align-items: end; }
.nono-rows { grid-column: 1; grid-row: 2; padding: 2px 0; display: grid; grid-template-rows: repeat(var(--h), var(--cell)); }
.nono-clue { display: flex; gap: .3em; color: var(--ink); font-weight: 700; font-variant-numeric: tabular-nums; }
.nono-cols .nono-clue { flex-direction: column; align-items: center; justify-content: end; padding-bottom: .3em; gap: .15em; }
.nono-rows .nono-clue { justify-content: end; align-items: center; padding-right: .4em; }
.nono-clue:nth-child(odd) { background: var(--clue-band); }
.nono-clue.done { color: var(--ink-faint); }
.nono-clue.error { color: var(--error); }
.nono-cells { grid-column: 2; grid-row: 2; display: grid; grid-template-columns: repeat(var(--w), var(--cell)); grid-template-rows: repeat(var(--h), var(--cell));
  box-sizing: content-box; border: 2px solid var(--ink); touch-action: none; background: var(--cell-bg); cursor: pointer; }
.nono-cell { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); position: relative; }
.nono-cell.edge-r { border-right: 2px solid var(--ink-soft); }
.nono-cell.edge-b { border-bottom: 2px solid var(--ink-soft); }
.nono-cell.last-c { border-right: none; }
.nono-cell.last-r { border-bottom: none; }
.nono-cell.filled { background: var(--ink); }
.nono-cell.cross::before, .nono-cell.cross::after { content: ''; position: absolute; left: 22%; right: 22%; top: 50%; height: 1.5px; background: var(--ink-soft); }
.nono-cell.cross::before { transform: rotate(45deg); }
.nono-cell.cross::after { transform: rotate(-45deg); }
.nono-cell[data-who]::after, .nono-cell.cross[data-who]::after { content: attr(data-who); position: absolute; right: 0; bottom: 0; left: auto; top: auto; width: .8em; height: 1em; transform: none; border-radius: 2px; background: var(--seat); color: #fff; font-size: calc(var(--cell) * .38); font-weight: 700; line-height: 1; text-align: center; pointer-events: none; }
.nono-cell.cross[data-who] > i { position: absolute; left: 22%; right: 22%; top: 50%; height: 1.5px; background: var(--ink-soft); transform: rotate(-45deg); }
.nono.solved .nono-cell[data-who]::after, .nono.solved .nono-cell > i { display: none; }
.nono-cell.preview { box-shadow: inset 0 0 0 2px var(--accent); }
.nono-cell.recommended { box-shadow: inset 0 0 0 3px var(--hint); }
.nono-cell.basis { outline: 2px dashed var(--hint); outline-offset: -3px; }
.nono-clue.recommended.recommended { background: var(--hint-fill); }
.nono-clue span.pick { color: var(--hint); text-decoration: underline; }
.nono.solved .nono-cell { border-color: transparent; }
.nono.solved .nono-cell.filled { background: var(--accent-strong); }
.nono.solved .nono-cell.cross::before, .nono.solved .nono-cell.cross::after { display: none; }
.nono.solved .nono-cells { border-color: var(--accent-strong); }
.nono-count { align-self: center; justify-self: center; color: var(--accent-strong); font-weight: 700; font-size: 14px; white-space: nowrap; pointer-events: none; }
.nono-tools { display: flex; gap: 8px; }
.nono-tools button { min-width: 88px; min-height: 40px; }
.nono-tools .tool-icon { display: inline-block; width: 14px; height: 14px; margin-right: 6px; vertical-align: -2px; }
.nono-tools .tool-fill { background: currentColor; border-radius: 2px; }
.nono.mosaic .nono-count { grid-column: 2; grid-row: 1; }
.nono.mosaic .nono-cell { display: flex; align-items: center; justify-content: center; }
.nono.mosaic .nono-cell b { position: relative; z-index: 1; font-size: calc(var(--cell) * .58); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--ink); pointer-events: none; }
.nono.mosaic .nono-cell.filled b { color: var(--cell-bg); }
.nono.mosaic .nono-cell.done b { opacity: .4; }
.nono.mosaic .nono-cell.error b { color: var(--error); opacity: 1; text-decoration: underline; }
.nono.mosaic .nono-cell.cross::before, .nono.mosaic .nono-cell.cross::after { opacity: .45; }
.nono.mosaic.solved .nono-cell b { opacity: .35; }
.nono .c1 { --paint: #31406b; --mark: circle(50%); --chip: circle(50%); }
.nono .c2 { --paint: #c0432f; --mark: inset(0); --chip: inset(0); }
.nono .c3 { --paint: #237a57; --mark: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); --chip: polygon(50% 0, 100% 28%, 100% 72%, 50% 100%, 0 72%, 0 28%); }
.nono .c4 { --paint: #8c5c08; --mark: polygon(50% 0, 100% 100%, 0 100%); --chip: polygon(50% 0, 100% 34%, 100% 100%, 0 100%, 0 34%); }
.nono.color .nono-clue { gap: 1px; }
.nono.color .nono-clue span { display: flex; align-items: center; justify-content: center; width: 1.35em; height: 1.35em; flex: none; color: #fff; background: var(--paint); clip-path: var(--chip); letter-spacing: -.06em; }
.nono.color .nono-clue span.zero { background: none; clip-path: none; color: var(--ink); }
.nono.color .nono-clue.done span { opacity: .35; }
.nono.color .nono-clue.error { box-shadow: inset 0 0 0 2px var(--error); }
.nono.color .nono-clue span.pick { color: #fff; text-decoration: underline; font-size: 1.1em; }
.nono.color .nono-cell.filled, .nono.color.solved .nono-cell.filled { background: var(--paint); }
.nono.color .nono-cell.filled::before { content: ''; position: absolute; left: 31%; top: 31%; width: 38%; height: 38%; background: rgba(255, 255, 255, .85); clip-path: var(--mark); }
.nono.color.solved .nono-cells { border-color: var(--ink-soft); }
.nono.color .nono-tools { gap: 6px; }
.nono.color .nono-tools button { min-width: 52px; padding-left: 8px; padding-right: 8px; }
.nono.color .nono-tools .tool-icon { width: 18px; height: 18px; margin: 0; vertical-align: -4px; background: var(--paint); clip-path: var(--mark); }
`;

const COLOR_LABELS = ['丸の色で塗る', '四角の色で塗る', 'ひし形の色で塗る', '三角の色で塗る'];
const TOOLS_HEIGHT = 50; // 「塗る」「×」の行と、その上の隙間

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('nonogram', CSS);
    const { width: w, height: h, colors = 0, around = null } = puzzle; // colors は色つきの絵の色の数（白黒は 0）。around はモザイク絵の盤の中の数字
    let state = initial;
    let decoration = {};
    let mode = FILLED;
    let stroke = null; // なぞっている途中 { pointer, start, axis, cells, value }
    let wasSolved = false;

    const clueNode = (clue, hues) => el('div', { class: 'nono-clue' }, (clue.length ? clue.map(n => n || '？') : [0]).map((n, k) => el('span', { text: String(n), class: hues ? (hues[k] ? `c${hues[k]}` : 'zero') : null })));
    const colClues = (puzzle.cols ?? []).map((clue, c) => clueNode(clue, puzzle.colColors?.[c]));
    const rowClues = (puzzle.rows ?? []).map((clue, r) => clueNode(clue, puzzle.rowColors?.[r]));
    const cells = Array.from({ length: w * h }, (_, i) => {
        const r = Math.floor(i / w);
        const c = i % w;
        const classes = ['nono-cell'];
        if ((c + 1) % 5 === 0 && c < w - 1) classes.push('edge-r');
        if ((r + 1) % 5 === 0 && r < h - 1) classes.push('edge-b');
        if (c === w - 1) classes.push('last-c');
        if (r === h - 1) classes.push('last-r');
        const number = around && around[i] !== null ? [el('b', { text: String(around[i]) })] : [];
        return el('div', { class: classes.join(' '), 'data-cell': i }, number);
    });
    const cellsEl = el('div', { class: 'nono-cells', role: 'grid', 'aria-label': '盤面' }, cells);
    const count = el('div', { class: 'nono-count', 'aria-live': 'polite' });
    const board = el('div', { class: 'nono-board' }, [
        count,
        el('div', { class: 'nono-cols' }, colClues),
        el('div', { class: 'nono-rows' }, rowClues),
        cellsEl
    ]);
    const fillButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'true', 'data-tool': 'fill' }, [el('span', { class: 'tool-icon tool-fill' }), '塗る']);
    const crossButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'cross' }, ['× を付ける']);
    // 色つきは、「塗る」の代わりに色ごとのボタン
    const fillButtons = colors
        ? Array.from({ length: colors }, (_, i) => el('button', { type: 'button', class: `tool c${i + 1}`, 'data-tool': `color${i + 1}`, 'aria-label': COLOR_LABELS[i] }, [el('span', { class: 'tool-icon' })]))
        : [fillButton];
    const tools = el('div', { class: 'nono-tools' }, [...fillButtons, crossButton]);
    const root = el('div', { class: colors ? 'nono color' : around ? 'nono mosaic' : 'nono' }, [board, tools]);
    root.style.setProperty('--w', w);
    root.style.setProperty('--h', h);
    container.replaceChildren(root);

    const setMode = (next) => {
        mode = next;
        fillButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(mode === valueOfColor(i + 1))));
        crossButton.setAttribute('aria-pressed', String(mode === CROSS));
    };
    fillButtons.forEach((button, i) => button.addEventListener('click', () => setMode(valueOfColor(i + 1))));
    setMode(FILLED);
    crossButton.addEventListener('click', () => setMode(CROSS));

    // 入れ物に収まる大きさ（数字の欄の幅は、いちばん長い数字の並びに合わせる）
    const maxRowChars = Math.max(1, ...(puzzle.rows ?? []).map(clue => (clue.length ? clue : [0]).reduce((sum, n) => sum + (puzzle.hidden && !n ? 1.6 : String(n).length) + 0.6, 0.4)));
    const maxColCount = Math.max(1, ...(puzzle.cols ?? []).map(clue => Math.max(1, clue.length)));
    const maxRowCount = Math.max(1, ...(puzzle.rows ?? []).map(clue => clue.length));
    // モザイク絵は外に数字がない（上は、なぞった長さを出すぶんだけ空ける）
    const rowWidth = (font) => (around ? 0 : colors ? maxRowCount * (font * 1.35 + 1) + font * 0.5 : maxRowChars * font * 0.62);
    const colHeight = (font) => (around ? 20 : colors ? maxColCount * (font * 1.35 + 1) + font * 0.4 : maxColCount * font * 1.15 + font * 0.4);
    const stopObserving = observeSize(container, ({ width, height }) => {
        const availableH = readOnly ? height : height - TOOLS_HEIGHT;
        let cell = 40;
        let font = 14;
        for (let i = 0; i < 3; i++) {
            const rowClueW = rowWidth(font);
            const colClueH = colHeight(font);
            cell = Math.floor(Math.min((width - rowClueW - 4) / w, (availableH - colClueH - 4) / h, 44));
            font = Math.max(9, Math.min(16, cell * 0.56));
        }
        cell = Math.max(12, cell);
        root.style.setProperty('--cell', `${cell}px`);
        root.style.setProperty('--clue-font', `${font}px`);
        root.style.setProperty('--row-clue-w', `${Math.ceil(rowWidth(font))}px`);
        root.style.setProperty('--col-clue-h', `${Math.ceil(colHeight(font))}px`);
    });

    // なぞりで実際に書くマス（別の印は書き換えない・消さない）
    const targets = () => {
        const from = state.cells[stroke.start];
        return stroke.cells.filter(cell => cell === stroke.start || state.cells[cell] === (stroke.value === EMPTY ? from : EMPTY));
    };

    // 協力：だれが付けた印かを、右下の番号（色と数字）で出す。× の2本目の線は ::after を使うので、印が付く間は i 要素で描く
    const markOwner = (node, seat) => {
        const who = seat < 0 ? '' : String(seat + 1);
        if ((node.dataset.who ?? '') === who) return;
        node.classList.remove('seat-1', 'seat-2', 'seat-3', 'seat-4');
        if (who) {
            node.dataset.who = who;
            node.classList.add(`seat-${who}`);
            if (!node.querySelector('i')) node.append(el('i'));
        } else {
            delete node.dataset.who;
            node.querySelector('i')?.remove();
        }
    };

    const paint = () => {
        const shown = state.cells.slice();
        if (stroke) targets().forEach(cell => { shown[cell] = stroke.value; });
        count.textContent = stroke && stroke.cells.length > 1 ? `${stroke.cells.length}マス` : '';
        const highlight = new Set(decoration.highlight ?? []);
        // 根拠のマス（{ k: 'basis', i }）と、根拠の数字（{ k: 'row' | 'col', i, n }）
        const marks = (decoration.highlight ?? []).filter(x => typeof x === 'object');
        const basis = new Set(marks.filter(x => x.k === 'basis').map(x => x.i));
        const markClue = (node, kind, index) => {
            const own = marks.filter(x => x.k === kind && x.i === index);
            node.classList.toggle('recommended', own.length > 0);
            [...node.children].forEach((span, n) => span.classList.toggle('pick', own.some(x => x.n === undefined || x.n === n)));
        };
        const preview = new Set(stroke?.cells ?? []);
        cells.forEach((node, i) => {
            const hue = colorOfValue(shown[i]);
            node.classList.toggle('filled', hue > 0);
            if (colors) for (let k = 1; k <= colors; k++) node.classList.toggle(`c${k}`, hue === k);
            node.classList.toggle('cross', shown[i] === CROSS);
            node.classList.toggle('preview', preview.has(i));
            node.classList.toggle('recommended', highlight.has(i));
            node.classList.toggle('basis', basis.has(i) && !highlight.has(i));
            markOwner(node, shown[i] === EMPTY ? -1 : decoration.owners?.[i] ?? -1);
        });
        const errors = new Set((decoration.errors ?? []).map(e => `${e.kind}:${e.index}`));
        const lineDone = (indexes, clue, hues) => {
            if (hues) {
                const found = colorRunsOf(indexes.map(i => colorOfValue(state.cells[i])));
                return found.length === clue.length && found.every(([length, color], k) => length === clue[k] && color === hues[k]);
            }
            const runs = runsOf(indexes.map(i => (state.cells[i] === FILLED ? 1 : 0)));
            // ？のある行・列は、全部のマスに印が付くまで薄くしない（途中でも数字と合ってしまうため）
            if (clue.includes(0) && indexes.some(i => state.cells[i] === EMPTY)) return false;
            return matchesClue(runs, clue);
        };
        rowClues.forEach((node, r) => {
            const indexes = Array.from({ length: w }, (_, c) => r * w + c);
            node.classList.toggle('done', lineDone(indexes, puzzle.rows[r], puzzle.rowColors?.[r]));
            node.classList.toggle('error', errors.has(`row:${r}`));
            markClue(node, 'row', r);
        });
        colClues.forEach((node, c) => {
            const indexes = Array.from({ length: h }, (_, r) => r * w + c);
            node.classList.toggle('done', lineDone(indexes, puzzle.cols[c], puzzle.colColors?.[c]));
            node.classList.toggle('error', errors.has(`col:${c}`));
            markClue(node, 'col', c);
        });
        if (around) {
            const bad = new Set((decoration.errors ?? []).filter(e => e.kind === 'clue').map(e => e.index));
            aroundCells(w, h).forEach((list, i) => {
                if (around[i] === null) return;
                const done = list.every(c => state.cells[c] !== EMPTY) && list.filter(c => state.cells[c] === FILLED).length === around[i];
                cells[i].classList.toggle('done', done);
                cells[i].classList.toggle('error', bad.has(i));
            });
        }
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    // なぞり：大きく動いている向き（行か列。同じなら前の向きのまま）に沿って、始めのマスから今のマスまで
    const strokeCells = (start, current) => {
        const sr = Math.floor(start / w);
        const sc = start % w;
        const cr = Math.floor(current / w);
        const cc = current % w;
        if (Math.abs(cr - sr) !== Math.abs(cc - sc)) stroke.axis = Math.abs(cr - sr) > Math.abs(cc - sc) ? 'col' : 'row';
        if (stroke.axis === 'col') {
            const step = cr >= sr ? 1 : -1;
            return Array.from({ length: Math.abs(cr - sr) + 1 }, (_, k) => (sr + k * step) * w + sc);
        }
        const step = cc >= sc ? 1 : -1;
        return Array.from({ length: Math.abs(cc - sc) + 1 }, (_, k) => sr * w + sc + k * step);
    };

    const onDown = (event) => {
        if (readOnly || decoration.solved || event.button > 0 || stroke) return;
        const cell = cellAt(cellsEl.getBoundingClientRect(), w, h, event.clientX, event.clientY);
        if (cell < 0) return;
        event.preventDefault();
        cellsEl.setPointerCapture?.(event.pointerId);
        stroke = { pointer: event.pointerId, start: cell, axis: null, cells: [cell], value: state.cells[cell] === mode ? EMPTY : mode };
        paint();
    };
    const onMove = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const rect = cellsEl.getBoundingClientRect();
        // 盤面の外に出ても、端のマスまでとみなす
        const x = Math.min(rect.right - 1, Math.max(rect.left + 1, event.clientX));
        const y = Math.min(rect.bottom - 1, Math.max(rect.top + 1, event.clientY));
        const cell = cellAt(rect, w, h, x, y);
        if (cell < 0) return;
        const next = strokeCells(stroke.start, cell);
        if (next.length !== stroke.cells.length || next.some((c, i) => c !== stroke.cells[i])) {
            stroke.cells = next;
            paint();
        }
    };
    const onUp = (event) => {
        if (!stroke || event.pointerId !== stroke.pointer) return;
        const strokeList = targets();
        const { value } = stroke;
        stroke = null;
        paint();
        onInput({ cells: strokeList, value });
    };
    cellsEl.addEventListener('pointerdown', onDown);
    cellsEl.addEventListener('pointermove', onMove);
    cellsEl.addEventListener('pointerup', onUp);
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
            // 新しく塗ったマスは軽くはねて現れ、× はふわっと出る（なぞったときは少しずつずらす）
            let order = 0;
            next.cells.forEach((value, i) => {
                if (value === prev.cells[i] || value === EMPTY) return;
                const delay = Math.min(order++ * 15, 150);
                if (value !== CROSS) Motion.popIn(cells[i], { duration: 220, delay });
                else Motion.fadeIn(cells[i], { duration: 180, delay });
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
