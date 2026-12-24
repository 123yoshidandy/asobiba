/**
 * 時計ソリティアの画面：時計の形の13の山と、下に「今の山」の札（大きく押せる）
 * 今の山は、太い枠と「次」の字で示す。ヒントの cells は札の番号
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { CENTER, playedState, remainingOf, total, rankOf, suitOf } from './logic.js';

const CSS = `
.clock { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; }
.clock svg { display: block; flex: none; touch-action: manipulation; }
.clock .pile { fill: var(--cell-bg); stroke: #8b8f96; stroke-width: 1; }
.clock .pile.now { stroke: var(--accent-strong); stroke-width: 3; fill: #fff3c4; }
.clock .card { fill: #fff; stroke: #4a4f57; stroke-width: 1; cursor: pointer; }
.clock .card.recommended { stroke: var(--hint); stroke-width: 3; fill: var(--hint-fill); }
.clock text { font-weight: 800; text-anchor: middle; pointer-events: none; }
.clock .red { fill: #b3261e; }
.clock .black { fill: #1c2128; }
.clock .label { fill: var(--ink-soft); font-size: 9px; }
.clock .note { fill: var(--ink); font-size: 14px; }
`;

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardName = (suit, rank) => `${SUIT_MARKS[suit]}${RANKS[rank]}`;
export const placeName = (rank) => (rank === CENTER ? '真ん中' : `${rank + 1}時`);

const W = 340;
const H = 420;
// 12時の山の上の字（山の上端より約9上）が切れない位置にする
const CLOCK_Y = 171;
const RADIUS_X = 137;
const RADIUS_Y = 137;
const PILE_W = 60;
const PILE_H = 44;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('clock-solitaire', CSS);
    let state = initial;
    let decoration = {};
    const board = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '盤面' });
    const root = el('div', { class: 'clock' }, [board]);
    container.replaceChildren(root);

    function paint() {
        const now = playedState(puzzle, state) ?? { used: new Array(13).fill(0), at: CENTER, count: 0 };
        const lit = new Set(decoration.highlight ?? []);
        const all = total(puzzle);
        const done = now.count === all;
        const nodes = [];
        const text = (value, x, y, cls, fontSize) => {
            const node = svg('text', { x, y, class: cls, 'font-size': fontSize, dy: 0 });
            node.textContent = value;
            nodes.push(node);
        };
        const card = (value, i, x, y, w, h, fontSize, tappable) => {
            nodes.push(svg('rect', { class: `card${lit.has(value) ? ' recommended' : ''}`, x, y, width: w, height: h, rx: 3, ...(tappable ? { 'data-pick': i } : {}) }));
            text(cardName(suitOf(value), rankOf(value)), x + w / 2, y + h / 2 + fontSize * 0.36, suitOf(value) === 1 || suitOf(value) === 2 ? 'red' : 'black', fontSize);
        };
        for (let p = 0; p < 13; p++) {
            const angle = ((p + 1) / 12) * Math.PI * 2;
            const cx = p === CENTER ? W / 2 : W / 2 + RADIUS_X * Math.sin(angle);
            const cy = p === CENTER ? CLOCK_Y : CLOCK_Y - RADIUS_Y * Math.cos(angle);
            const current = p === now.at && !done;
            const x = cx - PILE_W / 2;
            const y = cy - PILE_H / 2;
            nodes.push(svg('rect', { class: `pile${current ? ' now' : ''}`, x, y, width: PILE_W, height: PILE_H, rx: 5 }));
            text(current ? `次（${RANKS[p]}）` : RANKS[p], cx, y - 2, 'label', 9);
            remainingOf(puzzle, now, p).forEach(({ card: value, i }, k) => {
                card(value, i, x + 2 + (k % 2) * 29, y + 2 + Math.floor(k / 2) * 21, 27, 19, 11, current);
            });
        }
        // 下の段：今の山の札を大きく
        const hand = done ? [] : remainingOf(puzzle, now, now.at);
        const note = done ? `クリア！ ${all}枚` : hand.length ? `今の山：${placeName(now.at)}（残り ${all - now.count}枚）` : `行きづまりです（${placeName(now.at)}は空）。「待った」で戻れます`;
        text(note, W / 2, 352, 'note', 14);
        hand.forEach(({ card: value, i }, k) => {
            card(value, i, W / 2 - hand.length * 30 + k * 60 + 4, 362, 52, 52, 18, true);
        });
        board.replaceChildren(...nodes);
    }

    board.addEventListener('click', (event) => {
        if (readOnly || decoration.solved) return;
        const hit = event.target.closest?.('[data-pick]');
        if (hit) onInput({ pick: Number(hit.dataset.pick) });
    });

    const stopObserving = observeSize(container, ({ width, height }) => {
        const scale = Math.min(width / W, height / H, 1.5);
        board.setAttribute('width', Math.floor(W * scale));
        board.setAttribute('height', Math.floor(H * scale));
    });
    paint();

    return {
        update(next, options = {}) {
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
