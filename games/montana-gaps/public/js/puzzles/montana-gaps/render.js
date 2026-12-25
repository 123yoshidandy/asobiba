/**
 * ギャップスの画面。横長では4段、縦長では4列（上が先頭）に並べる
 * 札を押すと入るすき間へ送る。すき間を押すと、そこへ入る札を送る（先頭のすき間は、続けて 2 を選ぶ）
 * 赤と黒は、色のほかに、マークの形（♠♥♦♣）でも見分けられる。ヒントの cells は 'c札'・'tマス'・'redeal'
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { MAX_REDEALS, GAP, playedState, canMove, isDone, isPlaced, autoMoves, suitOf, rankOf } from './logic.js';

const CSS = `
.gaps { display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 4px; width: 100%; height: 100%; }
.gaps svg { display: block; flex: none; touch-action: none; cursor: pointer; }
.gaps .card { fill: #fff; stroke: #4a4f57; stroke-width: 1; }
.gaps .card.placed { fill: #dcefd9; stroke: #3d7a41; }
.gaps .slot { fill: rgba(0, 0, 0, .06); stroke: #8b8f96; stroke-width: 1.5; stroke-dasharray: 4 3; }
.gaps .head { fill: var(--accent-soft); }
.gaps text { font-weight: 800; pointer-events: none; font-variant-numeric: tabular-nums; }
.gaps .red { fill: #b3261e; }
.gaps .black { fill: #1c2128; }
.gaps .dead { fill: var(--ink-faint); }
.gaps .card.selected, .gaps .slot.selected { stroke: var(--accent-strong); stroke-width: 3; fill: #fff3c4; }
.gaps .card.recommended, .gaps .slot.recommended { stroke: var(--hint); stroke-width: 3; fill: var(--hint-fill); }
.gaps .gap-tools { flex: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.gaps .gap-tools .tool { min-height: 40px; padding: 0 14px; border-radius: 999px; border: 1.5px solid var(--accent-strong); background: var(--panel); color: var(--accent-strong); font-weight: 700; }
.gaps .gap-tools .tool:disabled { opacity: .4; }
.gaps .gap-tools .tool.recommended { border-color: var(--hint); background: var(--hint-fill); box-shadow: 0 0 0 2px var(--hint); }
.gaps .count { flex: none; margin: 0; line-height: 18px; font-size: 13px; color: var(--ink-soft); text-align: center; }
`;

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardName = (card) => `${SUIT_MARKS[suitOf(card)]}${RANKS[rankOf(card)]}`;
const TOOLS_HEIGHT = 66; // ボタンの行と、下の1行

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('gaps', CSS);
    const { ranks } = puzzle;
    const rows = puzzle.cells.length / ranks;
    let state = initial;
    let decoration = {};
    let selected = -1; // 選んでいる先頭のすき間
    let reason = '';   // 送れなかった理由（次に押すまで出す）
    let size = { width: 340, height: 420 };
    const board = svg('svg', { role: 'img', 'aria-label': '盤面' });
    const redeal = el('button', { class: 'tool', type: 'button' });
    const auto = el('button', { class: 'tool', type: 'button' });
    auto.textContent = '残りを自動で';
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    const root = el('div', { class: 'gaps' }, readOnly ? [board] : [board, el('div', { class: 'gap-tools' }, [redeal, auto]), count]);
    container.replaceChildren(root);

    const current = () => playedState(puzzle, state) ?? { cells: puzzle.cells, used: 0, count: 0 };
    const sources = (cells, to) => cells.map((_, i) => i).filter(i => i % ranks !== 0 || to % ranks !== 0).filter(i => canMove(ranks, cells, i, to));

    function paint() {
        const now = current();
        const gap = 2;
        const width = Math.max(120, size.width);
        const height = Math.max(100, size.height - (readOnly ? 0 : TOOLS_HEIGHT));
        const vertical = !readOnly && height > width * 1.05;
        let w, h;
        if (vertical) {
            w = Math.min(Math.floor((width - gap * (rows + 1)) / rows), 86);
            h = Math.max(16, Math.min(Math.floor((height - gap) / ranks) - gap, Math.floor(w * 0.7)));
        } else {
            w = Math.max(12, Math.min(Math.floor((width - gap * (ranks + 1)) / ranks), Math.floor((height / rows - gap * 3) / 1.45), 56));
            h = Math.floor(w * 1.45);
        }
        const rowGap = vertical ? gap + 2 : gap * 3;
        const boardWidth = vertical ? rows * (w + rowGap) + gap : ranks * (w + gap) + gap;
        const boardHeight = vertical ? ranks * (h + gap) + gap : rows * (h + rowGap);
        board.setAttribute('viewBox', `0 0 ${boardWidth} ${boardHeight}`);
        board.setAttribute('width', boardWidth);
        board.setAttribute('height', boardHeight);
        const lit = new Set(decoration.highlight ?? []);
        const open = selected >= 0 && now.cells[selected] === GAP ? new Set(sources(now.cells, selected)) : new Set();
        const nodes = [];
        const text = (value, x, y, cls, fontSize) => {
            const node = svg('text', { x, y, class: cls, 'font-size': fontSize, 'text-anchor': 'middle' });
            node.textContent = value;
            nodes.push(node);
        };
        now.cells.forEach((card, i) => {
            const row = Math.floor(i / ranks);
            const col = i % ranks;
            const x = vertical ? gap + row * (w + rowGap) : gap + col * (w + gap);
            const y = vertical ? gap + col * (h + gap) : rowGap / 2 + row * (h + rowGap);
            const data = { x, y, width: w, height: h, rx: 4, 'data-at': i };
            if (card === GAP) {
                const extra = `${col === 0 ? ' head' : ''}${i === selected ? ' selected' : ''}${lit.has(`t${i}`) ? ' recommended' : ''}`;
                nodes.push(svg('rect', { class: `slot${extra}`, ...data }));
                const left = col ? now.cells[i - 1] : null;
                const dead = col > 0 && (left === GAP || rankOf(left) === ranks - 1);
                const mark = dead ? '×' : col === 0 ? '2' : '';
                const fontSize = Math.min(w, h) * 0.5;
                if (mark) text(mark, x + w / 2, y + h / 2 + fontSize * 0.36, 'dead', fontSize);
                return;
            }
            const extra = `${isPlaced(ranks, now.cells, i) ? ' placed' : ''}${open.has(i) ? ' selected' : ''}${lit.has(`c${card}`) ? ' recommended' : ''}`;
            nodes.push(svg('rect', { class: `card${extra}`, ...data }));
            const color = suitOf(card) === 1 || suitOf(card) === 2 ? 'red' : 'black';
            if (vertical) {
                const fontSize = Math.min(h * 0.66, w * 0.34);
                text(cardName(card), x + w / 2, y + h / 2 + fontSize * 0.36, color, fontSize);
            } else {
                const fontSize = w * (rankOf(card) === 9 ? 0.5 : 0.6);
                text(RANKS[rankOf(card)], x + w / 2, y + h * 0.42, color, fontSize);
                text(SUIT_MARKS[suitOf(card)], x + w / 2, y + h * 0.86, color, w * 0.6);
            }
        });
        board.replaceChildren(...nodes);
        if (readOnly) return;
        const done = isDone(ranks, now.cells);
        const left = MAX_REDEALS - now.used;
        redeal.textContent = `配り直し（あと${left}回）`;
        redeal.disabled = done || left <= 0 || Boolean(decoration.solved);
        redeal.classList.toggle('recommended', lit.has('redeal'));
        auto.hidden = done || Boolean(decoration.solved) || !autoMoves(ranks, now.cells);
        const stuck = !done && !now.cells.some((card, to) => card === GAP && sources(now.cells, to).length);
        const stuckText = left > 0 ? '手詰まりです。配り直すか「待った」で戻れます' : '手詰まりです。「待った」で戻れます';
        count.textContent = decoration.solved ? `上がり！ 手数 ${now.count}` : reason || (stuck ? stuckText : `手数 ${now.count}`);
    }

    function send(input) {
        selected = -1;
        reason = '';
        onInput(input);
    }

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0) return;
        const hit = event.target.closest?.('[data-at]');
        if (!hit) return;
        event.preventDefault();
        const now = current();
        if (isDone(ranks, now.cells)) return;
        const at = Number(hit.dataset.at);
        const card = now.cells[at];
        reason = '';
        if (card === GAP) {
            const from = sources(now.cells, at);
            if (from.length === 1) return send({ from: from[0], to: at });
            if (from.length) {
                selected = at === selected ? -1 : at;
                reason = selected >= 0 ? '送る 2 を選んでください' : '';
            } else if (at % ranks && now.cells[at - 1] === GAP) reason = 'すき間のすぐ後ろには送れません';
            else if (at % ranks && rankOf(now.cells[at - 1]) === ranks - 1) reason = `${RANKS[ranks - 1]} のすぐ後ろには送れません`;
            else reason = 'ここへ入る札はありません';
        } else {
            if (selected >= 0 && canMove(ranks, now.cells, at, selected)) return send({ from: at, to: selected });
            // そろった先頭の 2 は、空いた先頭へ移しても意味がないので送らない
            const to = now.cells.findIndex((value, i) => value === GAP && canMove(ranks, now.cells, at, i) && !(i % ranks === 0 && at % ranks === 0));
            if (to >= 0) return send({ from: at, to });
            selected = -1;
            reason = `${cardName(card)} が入るすき間は、今はありません`;
        }
        paint();
    });
    redeal.addEventListener('click', () => { if (!decoration.solved) send({ redeal: true }); });
    auto.addEventListener('click', () => { if (!decoration.solved) send({ auto: true }); });

    const stopObserving = observeSize(container, (next) => {
        size = next;
        paint();
    });
    paint();

    return {
        update(next, options = {}) {
            if (next !== state) { selected = -1; reason = ''; }
            state = next;
            decoration = options;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
