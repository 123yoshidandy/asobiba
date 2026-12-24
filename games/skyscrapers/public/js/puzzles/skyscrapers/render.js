/**
 * ビルの見える数の画面
 * マスを押して選び、下の数字のボタンで入れる（「メモ」で候補）。外の数字を押すと意味が出る
 * 数字の下に、高さに合わせた長さの棒を描く。色だけで区別しない：合った外の数字には ✓、合わない数字は破線の丸と「！」、まちがいのマスは破線の枠
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { unitsOf, violations, visible, heightsOf, isPark, tallestOf } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.sky { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.sky svg { display: block; touch-action: manipulation; cursor: pointer; }
.sky .cell { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 1.4; }
.sky .cell.given { fill: var(--accent-soft); }
.sky .cell.selected { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 3; }
.sky .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.4; }
.sky .bar { fill: var(--accent); opacity: .35; pointer-events: none; }
.sky text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.sky .digit { fill: var(--accent-strong); font-weight: 600; }
.sky .digit.given { fill: var(--ink); font-weight: 800; }
.sky .digit.error { fill: var(--error); }
.sky .memo { fill: var(--ink-soft); }
.sky .clue { fill: var(--ink); font-weight: 800; }
.sky .clue.ok { fill: var(--ink-faint); }
.sky .clue.bad { fill: var(--error); }
.sky .hit { fill: transparent; }
.sky .hit.focus { fill: var(--accent-soft); }
.sky .err { fill: none; stroke: var(--error); stroke-width: 3; stroke-dasharray: 5 3; pointer-events: none; }
.sky .mini { fill: var(--error); font-weight: 800; }
.sky .tree { fill: var(--accent); pointer-events: none; }
.sky .tree.given { fill: var(--ink); }
.sky .tree.error { fill: var(--error); }
.sky .done { fill: var(--ink-soft); }
.sky-pad { display: flex; flex-direction: column; gap: 6px; }
.sky-pad .row { display: flex; gap: 5px; }
.sky-pad button { flex: 1 1 0; min-width: 0; min-height: 44px; padding: 0; border-radius: 10px; }
.sky-pad .digit { border: 1.5px solid var(--line); background: var(--cell-bg); color: var(--ink); font-size: 22px; font-weight: 700; }
.sky-pad.memo .digit { color: var(--accent-strong); font-size: 17px; }
.sky-note { margin: 0; min-height: 2.6em; max-width: 340px; padding: 0 4px; font-size: 13px; line-height: 1.3; text-align: center; color: var(--ink-soft); }
.sky-note.bad { color: var(--error); font-weight: 600; }
`;

const LEGEND = '外の数字は、そこから見えるビルの数です';
const SIDE_NAMES = { top: '上', bottom: '下', left: '左', right: '右' };

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('skyscrapers', CSS);
    const { size, clues, givens } = puzzle;
    const n = size * size;
    const park = isPark(puzzle) ? size : 0;    // 空き地を表す値（ふつうの盤では 0）
    const tall = tallestOf(puzzle);
    const total = size + 1.6;       // 外の数字の分を両側に 0.8 ずつ
    let state = initial;
    let decoration = {};
    let selected = -1;
    let focus = null;
    let memo = false;
    let warn = '';      // 入れられない理由（次の操作で消す）
    let lastHighlight = '';
    let prev = null;
    let wasSolved = false;

    const root = el('div', { class: 'sky' });
    const board = svg('svg', { viewBox: `-0.82 -0.82 ${total + 0.04} ${total + 0.04}`, role: 'img', 'aria-label': '盤面' });
    const note = el('p', { class: 'sky-note', 'aria-live': 'polite' }, [LEGEND]);
    const digitButtons = Array.from({ length: size }, (_, i) => el('button', { type: 'button', class: 'digit', 'aria-label': i + 1 === park ? '空き地を入れる' : `${i + 1} を入れる` }, [i + 1 === park ? '空地' : String(i + 1)]));
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool' }, ['消す']);
    const pad = el('div', { class: 'sky-pad' }, [el('div', { class: 'row' }, digitButtons), el('div', { class: 'row' }, [memoButton, eraseButton])]);
    root.append(board);
    if (!readOnly) root.append(note, pad);

    const cellRects = Array.from({ length: n }, (_, i) => svg('rect', {
        class: `cell${givens[i] ? ' given' : ''}`, x: i % size, y: Math.floor(i / size), width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i
    }));
    board.append(...cellRects);
    // 外の数字の場所
    const spots = [];
    for (const unit of unitsOf(size)) {
        for (const side of [unit.a, unit.b]) {
            const clue = clues[side][unit.index];
            if (!clue) continue;
            const k = unit.index + 0.5;
            const [x, y] = { top: [k, -0.4], bottom: [k, size + 0.4], left: [-0.4, k], right: [size + 0.4, k] }[side];
            const hit = svg('rect', { class: 'hit', x: x - 0.4, y: y - 0.4, width: 0.8, height: 0.8, rx: 0.4, 'data-clue': spots.length, 'aria-label': `${SIDE_NAMES[side]}の数字 ${clue}` });
            board.append(hit);
            spots.push({ unit, side, clue, x, y, hit });
        }
    }
    const layer = svg('g', { 'pointer-events': 'none' });
    board.append(layer);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const extra = readOnly ? 0 : 44 * 2 + 6 + 36 + 16;
        const px = Math.max(12, Math.min((width - 4) / (total + 0.04), (height - extra - 4) / (total + 0.04), 58));
        board.setAttribute('width', Math.floor(px * (total + 0.04)));
        board.setAttribute('height', Math.floor(px * (total + 0.04)));
        pad.style.width = `${Math.min(width - 4, Math.max(px * total, 300))}px`;
        note.style.width = pad.style.width;
    });

    const text = (cls, x, y, fontSize, content) => {
        const node = svg('text', { class: cls, x, y, 'font-size': fontSize });
        node.textContent = content;
        return node;
    };
    // 空き地の木（cx, cy を中心に、高さ s）
    const tree = (cls, cx, cy, s) => svg('path', { class: cls, d: `M${cx} ${cy - s / 2}L${cx + s * 0.38} ${cy + s * 0.22}H${cx + s * 0.08}V${cy + s / 2}H${cx - s * 0.08}V${cy + s * 0.22}H${cx - s * 0.38}Z` });
    const lineOf = (spot) => {
        const line = spot.unit.cells.map(c => state.values[c]);
        return spot.side === spot.unit.a ? line : line.reverse();
    };

    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        const nodes = [];
        const fresh = [];
        for (let i = 0; i < n; i++) {
            const col = i % size;
            const row = Math.floor(i / size);
            const v = state.values[i];
            cellRects[i].classList.toggle('recommended', lit.has(i));
            cellRects[i].classList.toggle('selected', i === selected && !lit.has(i));
            cellRects[i].setAttribute('aria-label', `${row + 1}行${col + 1}列 ${v ? `${givens[i] ? '最初の数字 ' : ''}高さ ${v}` : '空き'}`);
            if (park && v === park) cellRects[i].setAttribute('aria-label', `${row + 1}行${col + 1}列 ${givens[i] ? '最初の' : ''}空き地`);
            if (park && v === park) {
                const node = tree(`tree${givens[i] ? ' given' : errors.has(i) ? ' error' : ''}`, col + 0.5, row + 0.5, 0.64);
                nodes.push(node);
                if (prev && prev[i] !== v) fresh.push(node);
            } else if (v) {
                nodes.push(svg('rect', { class: 'bar', x: col + 0.82, y: row + 0.92 - 0.82 * (v / size), width: 0.1, height: 0.82 * (v / size) }));
                const digit = text(`digit${givens[i] ? ' given' : errors.has(i) ? ' error' : ''}`, col + 0.46, row + 0.53, 0.62, String(v));
                nodes.push(digit);
                if (prev && prev[i] !== v) fresh.push(digit);
            } else if (state.notes?.[i]) {
                for (let d = 1; d <= size; d++) {
                    if (!(state.notes[i] & (1 << d))) continue;
                    const k = d - 1;
                    const [x, y] = [col + ((k % 3) + 0.5) / 3, row + (Math.floor(k / 3) + 0.5) / 2];
                    nodes.push(d === park ? tree('tree', x, y, 0.3) : text('memo', x, y, 0.3, String(d)));
                }
            }
            if (errors.has(i)) nodes.push(svg('rect', { class: 'err', x: col + 0.07, y: row + 0.07, width: 0.86, height: 0.86, 'vector-effect': 'non-scaling-stroke' }));
        }
        spots.forEach((spot, index) => {
            const line = lineOf(spot);
            const full = line.every(Boolean) && new Set(line).size === size;
            const bad = line.every(Boolean) && visible(heightsOf(puzzle, line)) !== spot.clue;
            const ok = full && !bad;
            spot.hit.classList.toggle('focus', focus === index);
            nodes.push(text(`clue${bad ? ' bad' : ok ? ' ok' : ''}`, spot.x, spot.y + 0.02, 0.5, String(spot.clue)));
            if (ok) nodes.push(text('done', spot.x + 0.27, spot.y - 0.22, 0.26, '✓'));
            if (bad) nodes.push(text('mini', spot.x + 0.27, spot.y - 0.22, 0.3, '！'));
        });
        layer.replaceChildren(...nodes);
        fresh.forEach(node => Motion.popIn(node, { duration: 220 }));
        prev = state.values.slice();

        const why = errors.size ? violations(puzzle, state.values).reason : '';
        let message = why ? `まちがい：${why}` : LEGEND;
        if (focus !== null) {
            const spot = spots[focus];
            const line = lineOf(spot);
            message = `${SIDE_NAMES[spot.side]}から見ると ${spot.clue} 棟`;
            if (line.every(Boolean)) message += `（いまは ${visible(heightsOf(puzzle, line))} 棟）`;
            else if (spot.clue === 1) message += park ? `。いちばん手前のビルが、いちばん高い ${tall} です` : `。手前がいちばん高い ${size} です`;
            else if (spot.clue === tall) message += park ? `。ビルは手前から 1・2…${tall} の順です` : `。手前から 1・2…${size} の順です`;
        }
        if (warn) message = warn;
        note.textContent = message;
        note.classList.toggle('bad', !warn && focus === null && Boolean(why));
        pad.classList.toggle('memo', memo);
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
    };

    const enter = (digit) => {
        if (readOnly || decoration.solved) return;
        focus = null;
        warn = selected < 0 ? '先にマスを押して選びます'
            : givens[selected] ? 'はじめの数字は変えられません'
            : digit && memo && state.values[selected] ? '数字が入っています。消すとメモできます' : '';
        if (warn) return paint();
        if (digit && memo) onInput({ type: 'note', cell: selected, value: digit });
        else if (digit && state.values[selected] === digit) onInput({ type: 'set', cell: selected, value: 0 });
        else onInput({ type: 'set', cell: selected, value: digit });
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0) return;
        const { cell, clue } = event.target.dataset ?? {};
        if (cell === undefined && clue === undefined) return;
        event.preventDefault();
        warn = '';
        if (cell !== undefined) {
            focus = null;
            selected = Number(cell);
        } else focus = focus === Number(clue) ? null : Number(clue);
        paint();
    });
    digitButtons.forEach((button, i) => button.addEventListener('click', () => enter(i + 1)));
    eraseButton.addEventListener('click', () => enter(0));
    memoButton.addEventListener('click', () => {
        memo = !memo;
        warn = '';
        memoButton.setAttribute('aria-pressed', String(memo));
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            warn = '';
            const highlight = (options.highlight ?? []).join(',');
            if (highlight !== lastHighlight && options.highlight?.length === 1) {
                selected = options.highlight[0];
                focus = null;
            }
            lastHighlight = highlight;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
