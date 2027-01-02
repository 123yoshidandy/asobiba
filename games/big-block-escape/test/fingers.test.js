import { describe, it, expect, vi } from 'vitest';
import { render } from '../public/js/puzzles/big-block-escape/render.js';
import game from '../public/js/game.js';

const nodes = [];
vi.mock('../public/js/puzzles/common/dom.js', async (original) => {
    const node = (tag) => {
        const on = {};
        const item = {
            tag, on, addEventListener: (type, f) => { on[type] = f; }, append() {}, replaceChildren() {}, setAttribute() {}, remove() {},
            setPointerCapture() {}, getClientRects: () => [], classList: { add() {}, remove() {}, toggle() {} }, style: {},
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 })
        };
        nodes.push(item);
        return item;
    };
    return { ...await original(), injectStyle() {}, el: node, svg: node, observeSize: () => () => {} };
});
globalThis.document = { addEventListener() {}, removeEventListener() {}, querySelector: () => null };

const board = () => nodes.findLast(n => n.tag === 'svg');
const send = (type, pointerId, x, y) => board().on[type]?.({ type, pointerId, clientX: x, clientY: y, button: 0, preventDefault() {} });

describe('2本目の指', () => {
    it('引いている駒を、2本目の指で動かしたり置いたりしない', () => {
        const puzzle = game.type.generate(1, 'easy');
        const inputs = [];
        render({ replaceChildren() {} }, puzzle, game.type.initialState(puzzle), { onInput: (i) => inputs.push(i) });
        // 盤のどの駒かを押して、そのまま別の指が大きく動いて離れる
        for (let y = 40; y < 400; y += 60) {
            for (let x = 40; x < 400; x += 60) {
                send('pointerdown', 1, x, y);
                for (const [dx, dy] of [[90, 0], [-90, 0], [0, 90], [0, -90]]) {
                    send('pointermove', 2, x + dx, y + dy);
                    send('pointerup', 2, x + dx, y + dy);
                }
                send('pointercancel', 1, x, y);
            }
        }
        expect(inputs).toEqual([]);
    });
});
