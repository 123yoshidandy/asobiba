// games/futoshiki からコピーしたファイル。ここでは直さず、games/futoshiki で直してから同期する
/**
 * 不等式の画面
 * マスを押して選び、下の数字のボタン（キーボードの数字でもよい）で入れる。「メモ」にすると、候補の数字を小さく書く
 * マスとマスのあいだに、大きな不等号（とがったほうが小さい数字）を描く。記号を押すと、その意味と、わかっている数字からの帰結が出る
 * 選んだマスの行・列と、同じ数字を薄く色付けする。ヒントで光ったマスは、そのまま選ぶ
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { geometry, filledGrid, directionName } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.fut { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.fut svg { display: block; touch-action: none; cursor: pointer; }
.fut .cell { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 1.6; }
.fut .cell.peer { fill: var(--clue-band); }
.fut .cell.linked { fill: var(--accent-soft); }
.fut .cell.same { fill: var(--accent-soft); }
.fut .cell.selected { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 3; }
.fut .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.fut .cell.given-cell { stroke-width: 2.4; }
.fut .hit { fill: transparent; }
.fut .hit.focus { fill: var(--accent-soft); }
.fut .sign { fill: none; stroke: var(--accent-strong); stroke-width: 4.2; stroke-linecap: round; stroke-linejoin: round; opacity: .88; pointer-events: none; }
.fut .sign.near, .fut .sign.focus { opacity: 1; }
.fut .sign.bad { stroke: var(--error); opacity: 1; }
.fut text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.fut .given { fill: var(--ink); font-weight: 800; }
.fut .value { fill: var(--accent-strong); font-weight: 600; }
.fut .value.error { fill: var(--error); }
.fut .note { fill: var(--ink-soft); }
.fut.solved .value { fill: var(--ink); }
.fut-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.fut-note.focus { color: var(--ink); font-weight: 600; }
.fut-pad { display: flex; flex-direction: column; gap: 6px; }
.fut-pad .row { display: flex; gap: 5px; }
.fut-pad button { flex: 1 1 0; min-width: 0; min-height: 44px; padding: 0; border-radius: 10px; border: 1.5px solid var(--line); background: var(--panel, var(--cell-bg)); color: var(--ink); }
.fut-pad .digit { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.fut-pad .digit.done { color: var(--ink-faint); }
.fut-pad .tool { font-size: 15px; font-weight: 700; }
.fut-pad .tool[aria-pressed="true"] { background: var(--accent); border-color: var(--accent-strong); color: #fff; }
.fut-pad.memo .digit { color: var(--accent-strong); font-size: 17px; }
.fut-pad button:active { background: var(--accent-soft); }
`;

const GAP = 0.64;       // マスとマスのあいだ（マス1個を1とする）。ここに不等号を描く
const PAD_GAP = 8;
const PAD_ROW = 44;
const NOTE_HEIGHT = 36;
const LEGEND = 'とがったほうが小さい数字です（記号を押すと、意味が出ます）';

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('futoshiki', CSS);
    const { size, givens, lt } = puzzle;
    const geo = geometry(size);
    const n = size * size;
    const at = (index) => index * (1 + GAP);          // 列・行の番号から、左上の位置
    const total = size + (size - 1) * GAP;
    const noteCols = Math.ceil(Math.sqrt(size));
    const noteRows = Math.ceil(size / noteCols);
    let state = initial;
    let decoration = {};
    let selected = -1;
    let focusSign = -1;
    let memo = false;
    let lastHighlight = '';
    let prevGrid = null;   // 前に描いた数字（新しく置いた数字だけを軽く出すため）
    let wasSolved = false;

    const root = el('div', { class: 'fut' });
    const board = svg('svg', { viewBox: `-0.06 -0.06 ${total + 0.12} ${total + 0.12}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = el('p', { class: 'fut-note', 'aria-live': 'polite' }, [LEGEND]);
    if (!readOnly) root.append(note);

    // 動かない部分：マス（選択やヒントの色）と、不等号
    const cellRects = Array.from({ length: n }, (_, i) => {
        const rect = svg('rect', { class: `cell${givens[i] ? ' given-cell' : ''}`, x: at(i % size), y: at(Math.floor(i / size)), width: 1, height: 1, rx: 0.09, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        return rect;
    });
    // 不等号：[a, b] は a ＜ b。記号の先（とがったほう）が、小さいマスのほうを向く
    const signs = lt.map(([a, b], index) => {
        const horizontal = Math.abs(a - b) === 1;
        const first = Math.min(a, b);
        const r = Math.floor(first / size);
        const c = first % size;
        const cx = horizontal ? at(c) + 1 + GAP / 2 : at(c) + 0.5;
        const cy = horizontal ? at(r) + 0.5 : at(r) + 1 + GAP / 2;
        const hit = svg('rect', horizontal
            ? { class: 'hit', x: cx - GAP / 2, y: at(r), width: GAP, height: 1, 'data-sign': index }
            : { class: 'hit', x: at(c), y: cy - GAP / 2, width: 1, height: GAP, 'data-sign': index });
        const s = 0.25;   // 記号の高さ（半分）
        const d = 0.14;   // 記号の奥行き（半分）
        let path;
        if (horizontal) {
            path = a < b   // 左が小さい：とがったほうが左（＜）
                ? `M${cx + d} ${cy - s}L${cx - d} ${cy}L${cx + d} ${cy + s}`
                : `M${cx - d} ${cy - s}L${cx + d} ${cy}L${cx - d} ${cy + s}`;
        } else {
            path = a < b   // 上が小さい：とがったほうが上（∧）
                ? `M${cx - s} ${cy + d}L${cx} ${cy - d}L${cx + s} ${cy + d}`
                : `M${cx - s} ${cy - d}L${cx} ${cy + d}L${cx + s} ${cy - d}`;
        }
        const mark = svg('path', { class: 'sign', d: path, 'vector-effect': 'non-scaling-stroke' });
        board.append(hit, mark);
        return { a, b, hit, mark };
    });
    const textLayer = svg('g');
    board.append(textLayer);

    // 数字のボタン（1 行に全部）と、「メモ」「消す」
    const digitButtons = Array.from({ length: size }, (_, i) => el('button', { type: 'button', class: 'digit', 'data-digit': i + 1, 'aria-label': `${i + 1} を入れる` }, [String(i + 1)]));
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'memo' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool', 'data-tool': 'erase' }, ['消す']);
    const pad = el('div', { class: 'fut-pad' }, [el('div', { class: 'row' }, digitButtons), el('div', { class: 'row' }, [memoButton, eraseButton])]);
    if (!readOnly) root.append(pad);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : PAD_ROW * 2 + 6 + PAD_GAP * 2 + NOTE_HEIGHT;
        const px = Math.max(16 * total / size, Math.min((width - 4) / (total + 0.12), (height - extra - 4) / (total + 0.12), 58));
        board.setAttribute('width', Math.floor(px * (total + 0.12)));
        board.setAttribute('height', Math.floor(px * (total + 0.12)));
        pad.style.width = `${Math.min(width - 4, Math.max(px * total, 300))}px`;
        note.style.width = pad.style.width;
    });

    // 記号を押したときの説明
    const signText = (index) => {
        const { a, b } = signs[index];
        const grid = filledGrid(puzzle, state.values);
        const lower = directionName(size, b, a);    // 小さい側のマスは、大きい側から見てどの向きか
        const upper = directionName(size, a, b);
        let text = `${lower}のマスは、${upper}のマスより小さい数字です`;
        if (grid[a] && grid[b]) text += `（いまは ${grid[a]} と ${grid[b]}。${grid[a] < grid[b] ? '合っています' : '合っていません'}）`;
        else if (grid[a]) text += `（${lower}が ${grid[a]} なので、${upper}は ${grid[a] + 1} 以上）`;
        else if (grid[b]) text += `（${upper}が ${grid[b]} なので、${lower}は ${grid[b] - 1} 以下）`;
        return text;
    };

    const paint = () => {
        const grid = filledGrid(puzzle, state.values);
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const peers = new Set(selected >= 0 ? geo.peers[selected] : []);
        const sameDigit = selected >= 0 ? grid[selected] : 0;
        const linked = new Set(focusSign >= 0 ? [signs[focusSign].a, signs[focusSign].b] : []);
        cellRects.forEach((rect, i) => {
            rect.classList.toggle('recommended', lit.has(i));
            rect.classList.toggle('selected', i === selected && !lit.has(i));
            rect.classList.toggle('peer', peers.has(i));
            rect.classList.toggle('linked', linked.has(i));
            rect.classList.toggle('same', Boolean(sameDigit) && grid[i] === sameDigit && i !== selected);
        });
        signs.forEach(({ a, b, hit, mark }, index) => {
            const bad = Boolean(grid[a] && grid[b] && grid[a] >= grid[b]);
            mark.classList.toggle('bad', bad);
            mark.classList.toggle('near', selected >= 0 && (a === selected || b === selected));
            mark.classList.toggle('focus', index === focusSign);
            hit.classList.toggle('focus', index === focusSign);
        });
        if (focusSign >= 0) note.textContent = signText(focusSign);
        else note.textContent = LEGEND;
        note.classList.toggle('focus', focusSign >= 0);

        const texts = [];
        const fresh = [];
        for (let i = 0; i < n; i++) {
            const x = at(i % size) + 0.5;
            const y = at(Math.floor(i / size)) + 0.5;
            if (grid[i]) {
                const text = svg('text', { class: givens[i] ? 'given' : `value${errors.has(i) ? ' error' : ''}`, x, y: y + 0.03, 'font-size': 0.62 });
                text.textContent = String(grid[i]);
                texts.push(text);
                // 新しく置いた（書き替えた）数字は、軽くはねて現れる
                if (prevGrid && !givens[i] && prevGrid[i] !== grid[i]) fresh.push(text);
                continue;
            }
            const notes = state.notes[i];
            if (!notes) continue;
            for (let d = 1; d <= size; d++) {
                if (!(notes & (1 << d))) continue;
                const k = d - 1;
                const text = svg('text', {
                    class: 'note',
                    x: at(i % size) + (((k % noteCols) + 0.5) / noteCols),
                    y: at(Math.floor(i / size)) + ((Math.floor(k / noteCols) + 0.5) / noteRows) + 0.02,
                    'font-size': 0.27
                });
                text.textContent = String(d);
                texts.push(text);
            }
        }
        textLayer.replaceChildren(...texts);
        fresh.forEach(text => Motion.popIn(text, { duration: 240 }));
        prevGrid = grid;
        // 解けた瞬間だけ、盤を軽く目立たせる
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        // 数字を全部置き終えたボタンは薄くする
        const counts = new Array(size + 1).fill(0);
        grid.forEach(d => { counts[d]++; });
        digitButtons.forEach((button, i) => button.classList.toggle('done', counts[i + 1] >= size));
        pad.classList.toggle('memo', memo);
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    const enter = (digit) => {
        if (readOnly || decoration.solved || selected < 0 || givens[selected]) return;
        if (digit && memo && !state.values[selected]) onInput({ type: 'note', cell: selected, value: digit });
        else if (digit && state.values[selected] === digit) onInput({ type: 'set', cell: selected, value: 0 });
        else onInput({ type: 'set', cell: selected, value: digit });
    };
    const select = (cell) => {
        selected = cell;
        focusSign = -1;
        paint();
    };
    const setMemo = (on) => {
        memo = on;
        memoButton.setAttribute('aria-pressed', String(memo));
        paint();
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0) return;
        const target = event.target;
        if (target.dataset?.cell !== undefined) {
            event.preventDefault();
            select(Number(target.dataset.cell));
        } else if (target.dataset?.sign !== undefined) {
            event.preventDefault();
            const index = Number(target.dataset.sign);
            focusSign = focusSign === index ? -1 : index;
            paint();
        }
    });
    digitButtons.forEach((button, i) => button.addEventListener('click', () => enter(i + 1)));
    eraseButton.addEventListener('click', () => enter(0));
    memoButton.addEventListener('click', () => setMemo(!memo));

    // キーボード：数字で入れる・0 や Backspace で消す・矢印で動く・M でメモの切り替え
    const onKey = (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? '')) return;
        if (!root.isConnected || decoration.solved) return;
        const moves = { ArrowUp: -size, ArrowDown: size, ArrowLeft: -1, ArrowRight: 1 };
        if (/^[1-9]$/.test(event.key) && Number(event.key) <= size) enter(Number(event.key));
        else if (['0', 'Backspace', 'Delete'].includes(event.key)) enter(0);
        else if (event.key === 'm' || event.key === 'M') setMemo(!memo);
        else if (moves[event.key]) {
            if (selected < 0) select(0);
            else {
                const next = selected + moves[event.key];
                const sameRow = Math.abs(moves[event.key]) === 1 ? Math.floor(next / size) === Math.floor(selected / size) : true;
                if (next >= 0 && next < n && sameRow) select(next);
            }
        } else return;
        event.preventDefault();
    };
    if (!readOnly) document.addEventListener('keydown', onKey);

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            // ヒントで光ったマスが1つなら、そのマスを選んでおく（すぐ数字を入れられるように）
            const highlight = (options.highlight ?? []).join(',');
            if (highlight !== lastHighlight && options.highlight?.length === 1) {
                selected = options.highlight[0];
                focusSign = -1;
            }
            lastHighlight = highlight;
            paint();
        },
        destroy() {
            stopObserving();
            document.removeEventListener('keydown', onKey);
            root.remove();
        }
    };
}
