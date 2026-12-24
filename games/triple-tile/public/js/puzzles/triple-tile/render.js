/**
 * 三枚そろえの画面：重なった札と、下の置き場（7つ）
 * 絵は形がすべて違う（色だけに頼らない）。取れない札は暗くする。ヒントの cells は札の番号
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { SLOTS, playedState, isFree } from './logic.js';

const CSS = `
.triple { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; }
.triple svg { display: block; flex: none; touch-action: manipulation; }
.triple .tile { fill: #fffdf6; stroke: #6b5b3e; stroke-width: .08; cursor: pointer; }
.triple .tile.covered { fill: #a9a494; cursor: default; }
.triple .tile.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: .18; }
.triple .side { fill: #8a7a58; }
.triple .picture { pointer-events: none; stroke: rgba(0, 0, 0, .45); stroke-width: .7; }
.triple .picture.dim { opacity: .45; }
.triple .slot { fill: rgba(0, 0, 0, .08); stroke: #8b8f96; stroke-width: .06; }
.triple .note { fill: var(--ink-soft); font-size: .7px; text-anchor: middle; }
.triple .note.full { fill: var(--error); font-size: .55px; font-weight: 800; }
`;

export const KIND_NAMES = ['丸', '三角', '四角', 'ひし形', '十字', '星', '横棒', '縦棒', '手裏剣', '山', '輪', 'ハート', '月', '矢印'];
const SHAPES = [
    ['#d9453b', 'M0-7a7 7 0 1 0 .01 0z'],
    ['#3470c4', 'M0-8L8 6H-8z'],
    ['#c98a0c', 'M-6-6H6V6H-6z'],
    ['#3f9a4d', 'M0-8L7 0 0 8-7 0z'],
    ['#8450b0', 'M-2.5-8H2.5V-2.5H8V2.5H2.5V8H-2.5V2.5H-8V-2.5H-2.5z'],
    ['#8a5a32', 'M0-8L2.4-2.6 8-2.2 3.7 1.6 5 7.4 0 4.3-5 7.4-3.7 1.6-8-2.2-2.4-2.6z'],
    ['#c2457a', 'M-8-3H8V3H-8z'],
    ['#1f8a90', 'M-3-8H3V8H-3z'],
    ['#566070', 'M-7-4L-4-7 0-3 4-7 7-4 3 0 7 4 4 7 0 3-4 7-7 4-3 0z'],
    ['#2c3a70', 'M-8 6L-3-5 0 1 3-5 8 6z'],
    ['#d0622a', 'M0-8a8 8 0 1 0 .01 0zM0-4a4 4 0 1 1-.01 0z'],
    ['#d63a6a', 'M0 7L-7 0C-10-4-6-9 0-4 6-9 10-4 7 0z'],
    ['#6a7a10', 'M2-8A8 8 0 1 0 8 4 6.5 6.5 0 0 1 2-8z'],
    ['#10508a', 'M0-8L8 0H3V8H-3V0H-8z']
];

const BOARD = 14; // 札の半分を1とした盤の幅と高さ（7枚ぶん）
const LIFT = 0.12; // 上の段ほど少し上にずらす
const TRAY_Y = BOARD + 0.5;
const VIEW_W = BOARD + 0.4;
// 下の「残り」の字（置き場の下 0.8）が切れない高さ
const VIEW_H = BOARD + 4.1;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('triple-tile', CSS);
    let state = initial;
    let decoration = {};
    // 図の小さな問題は、使う所だけを描く
    const spanX = Math.max(...puzzle.tiles.map(t => t[0])) + 2;
    const spanY = Math.max(...puzzle.tiles.map(t => t[1])) + 2;
    const viewW = readOnly ? Math.max(spanX, 8) + 0.4 : VIEW_W;
    const trayY = readOnly ? spanY + 0.5 : TRAY_Y;
    const viewH = readOnly ? trayY + viewW / SLOTS + 0.4 : VIEW_H;
    const slot = (viewW - 0.4) / SLOTS;
    const board = svg('svg', { viewBox: `-0.2 -0.4 ${viewW} ${viewH}`, role: 'img', 'aria-label': '盤面' });
    const root = el('div', { class: 'triple' }, [board]);
    container.replaceChildren(root);

    const picture = (kind, cx, cy, size, dim = false) => svg('path', {
        class: `picture${dim ? ' dim' : ''}`, fill: SHAPES[kind][0], 'fill-rule': 'evenodd',
        d: SHAPES[kind][1], transform: `translate(${cx} ${cy}) scale(${size / 20})`
    });

    function paint() {
        const now = playedState(puzzle, state) ?? playedState(puzzle, { moves: '' });
        const lit = new Set(decoration.highlight ?? []);
        const nodes = [];
        const order = puzzle.tiles.map((_, i) => i).sort((a, b) => puzzle.tiles[a][2] - puzzle.tiles[b][2] || puzzle.tiles[a][1] - puzzle.tiles[b][1]);
        for (const i of order) {
            if (now.taken[i]) continue;
            const [x, y, z, kind] = puzzle.tiles[i];
            const top = y - z * LIFT;
            const free = isFree(puzzle.tiles, now.taken, i);
            nodes.push(svg('rect', { class: 'side', x: x + 0.04, y: top + 0.25, width: 1.92, height: 1.9, rx: 0.3 }));
            nodes.push(svg('rect', { class: `tile${free ? '' : ' covered'}${lit.has(i) ? ' recommended' : ''}`, x: x + 0.04, y: top + 0.04, width: 1.92, height: 1.92, rx: 0.28, 'data-tile': i }));
            nodes.push(picture(kind, x + 1, top + 1, 1.5, !free));
        }
        for (let k = 0; k < SLOTS; k++) {
            nodes.push(svg('rect', { class: 'slot', x: k * slot + 0.04, y: trayY, width: slot - 0.08, height: slot - 0.08, rx: 0.25 }));
            if (now.tray[k] !== undefined) nodes.push(picture(now.tray[k], k * slot + slot / 2, trayY + slot / 2, slot * 0.8));
        }
        if (!readOnly) {
            const full = now.tray.length >= SLOTS;
            const note = svg('text', { class: `note${full ? ' full' : ''}`, x: (viewW - 0.4) / 2, y: trayY + slot + 0.8, dy: 0 });
            note.textContent = decoration.solved ? 'クリア！' : full ? '置き場がいっぱいです。「待った」で戻しましょう' : `残り ${puzzle.tiles.length - now.count}枚`;
            nodes.push(note);
        }
        board.replaceChildren(...nodes);
    }

    board.addEventListener('click', (event) => {
        if (readOnly || decoration.solved) return;
        const hit = event.target.closest?.('[data-tile]');
        if (hit) onInput({ take: Number(hit.dataset.tile) });
    });

    const stopObserving = observeSize(container, ({ width, height }) => {
        const unit = Math.min(width / viewW, height / viewH, 34);
        board.setAttribute('width', Math.floor(viewW * unit));
        board.setAttribute('height', Math.floor(viewH * unit));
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
