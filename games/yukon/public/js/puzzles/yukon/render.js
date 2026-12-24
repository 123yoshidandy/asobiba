/**
 * ユーコンの画面：上に組札（4つ）、下に列。札を押して選び、移す先の列を押す
 * 赤と黒は、色のほかに、マークの形（♠♥♦♣）でも見分けられる。ヒントの cells は 'c札'・'t列'・'f組'
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { playedState, startBoard, canMove, hasMove, suitOf, rankOf, isRed, isDone } from './logic.js';

const CSS = `
.yukon { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 100%; height: 100%; }
.yukon svg { display: block; flex: none; touch-action: none; cursor: pointer; }
.yukon .card { fill: #fff; stroke: #4a4f57; stroke-width: 1; }
.yukon .back { fill: #4a6a8a; stroke: #2d445c; stroke-width: 1; }
.yukon .slot { fill: rgba(0, 0, 0, .05); stroke: #8b8f96; stroke-width: 1.5; stroke-dasharray: 4 3; }
.yukon text { font-weight: 800; pointer-events: none; font-variant-numeric: tabular-nums; }
.yukon .red { fill: #b3261e; }
.yukon .black { fill: #1c2128; }
.yukon .empty { fill: var(--ink-soft); }
.yukon .selected { stroke: var(--accent-strong); stroke-width: 3; fill: #fff3c4; }
.yukon .recommended { stroke: var(--hint); stroke-width: 3; fill: var(--hint-fill); }
.yukon .count { flex: none; margin: 0; line-height: 20px; font-size: 14px; color: var(--ink-soft); }
`;

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardName = (suit, rank) => `${SUIT_MARKS[suit]}${RANKS[rank]}`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('yukon', CSS);
    let state = initial;
    let decoration = {};
    let selected = null; // { from, index }
    let reason = '';     // 動かせなかった理由（次に押すまで出す）
    let size = { width: 340, height: 420 };
    const board = svg('svg', { role: 'img', 'aria-label': '盤面' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    const root = el('div', { class: 'yukon' }, readOnly ? [board] : [board, count]);
    container.replaceChildren(root);

    const current = () => playedState(puzzle, state) ?? { ...startBoard(puzzle), count: 0 };

    function paint() {
        const now = current();
        const cols = now.columns.length;
        const slots = Math.max(cols, 4);
        const gap = 3;
        const height = size.height - (readOnly ? 0 : 24);
        const w = Math.max(14, Math.floor(Math.min((size.width - gap * (slots + 1)) / slots, height / 5, 58)));
        const h = Math.floor(w * 1.35);
        const width = slots * (w + gap) + gap;
        const top = h + 10;
        const longest = Math.max(...now.columns.map(c => c.length), 1);
        const step = Math.max(9, Math.min(h * 0.5, (height - top - h - 2) / Math.max(1, longest - 1)));
        const total = Math.max(height, top + h + (longest - 1) * step + 2);
        board.setAttribute('viewBox', `0 0 ${width} ${total}`);
        board.setAttribute('width', width);
        board.setAttribute('height', total);
        const lit = new Set(decoration.highlight ?? []);
        const nodes = [];
        const text = (value, x, y, cls, fontSize, anchor = 'start') => {
            const node = svg('text', { x, y, class: cls, 'font-size': fontSize, 'text-anchor': anchor, dy: 0 });
            node.textContent = value;
            nodes.push(node);
        };
        const face = (card, x, y, extra, data, big) => {
            nodes.push(svg('rect', { class: `card${extra}`, x, y, width: w, height: h, rx: 4, ...data }));
            const color = isRed(card) ? 'red' : 'black';
            const fontSize = Math.min(w * 0.42, Math.max(9, step * 0.85, big ? w * 0.42 : 0));
            text(cardName(suitOf(card), rankOf(card)), x + w / 2, y + fontSize * 0.95, color, fontSize, 'middle');
            if (big) text(SUIT_MARKS[suitOf(card)], x + w / 2, y + h - 6, color, w * 0.55, 'middle');
        };
        // 組札
        for (let s = 0; s < 4; s++) {
            const x = gap + s * (w + gap);
            const data = { 'data-found': s };
            const extra = lit.has(`f${s}`) ? ' recommended' : '';
            if (now.found[s]) face(s * 13 + now.found[s] - 1, x, 2, extra, data, true);
            else {
                nodes.push(svg('rect', { class: `slot${extra}`, x, y: 2, width: w, height: h, rx: 4, ...data }));
                text(SUIT_MARKS[s], x + w / 2, 2 + h * 0.65, 'empty', w * 0.55, 'middle');
            }
        }
        now.columns.forEach((column, c) => {
            const x = gap + c * (w + gap);
            const target = lit.has(`t${c}`) ? ' recommended' : '';
            if (!column.length) nodes.push(svg('rect', { class: `slot${target}`, x, y: top, width: w, height: h, rx: 4, 'data-col': c }));
            column.forEach((card, i) => {
                const y = top + i * step;
                const data = { 'data-col': c, 'data-index': i };
                if (i < now.down[c]) {
                    nodes.push(svg('rect', { class: 'back', x, y, width: w, height: h, rx: 4, ...data }));
                    return;
                }
                const picked = selected && selected.from === c && i >= selected.index;
                const last = i === column.length - 1;
                const extra = picked ? ' selected' : lit.has(`c${card}`) || (last && target) ? ' recommended' : '';
                face(card, x, y, extra, data, last);
            });
        });
        board.replaceChildren(...nodes);
        const stuck = !isDone(now) && !hasMove(puzzle, now) ? '動かせる札がありません。「待った」で戻れます' : '';
        count.textContent = decoration.solved ? `クリア！ 手数 ${now.count}` : reason || stuck || `手数 ${now.count}`;
    }

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0) return;
        const hit = event.target.closest?.('[data-col], [data-found]');
        if (!hit) return;
        event.preventDefault();
        const now = current();
        if (isDone(now)) return;
        reason = '';
        const send = (to) => {
            const move = { ...selected, to };
            selected = null;
            onInput(move);
        };
        if (hit.dataset.found !== undefined) {
            if (selected && canMove(puzzle, now, selected.from, selected.index, 'f')) send('f');
            return;
        }
        const col = Number(hit.dataset.col);
        const index = hit.dataset.index === undefined ? -1 : Number(hit.dataset.index);
        if (selected && selected.from !== col && canMove(puzzle, now, selected.from, selected.index, col)) return send(col);
        if (selected && !now.columns[col].length && rankOf(now.columns[selected.from][selected.index]) !== puzzle.ranks - 1) reason = `空いた列には ${RANKS[puzzle.ranks - 1]} から置けます`;
        if (selected && selected.from === col && selected.index === index) {
            if (canMove(puzzle, now, col, index, 'f')) return send('f');
            selected = null;
        } else selected = index >= now.down[col] ? { from: col, index } : null;
        paint();
    });

    const stopObserving = observeSize(container, (next) => {
        size = next;
        paint();
    });
    paint();

    return {
        update(next, options = {}) {
            if (next !== state) { selected = null; reason = ''; }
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
