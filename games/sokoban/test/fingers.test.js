import { describe, it, expect, vi } from 'vitest';
import { render } from '../public/js/puzzles/sokoban/render.js';
import game from '../public/js/game.js';

const nodes = [];
vi.mock('../public/js/puzzles/common/dom.js', async (original) => {
    const node = (tag) => {
        const on = {};
        const item = {
            tag, on, addEventListener: (type, f) => { on[type] = f; }, append() {}, replaceChildren() {}, setAttribute() {}, remove() {},
            setPointerCapture() {}, getClientRects: () => [], querySelectorAll: () => [], classList: { add() {}, remove() {}, toggle() {} }, style: {},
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
    it('なぞりを奪って、荷物番を動かさない', () => {
        const puzzle = game.type.generate(0, 'easy');
        const inputs = [];
        render({ replaceChildren() {} }, puzzle, game.type.initialState(puzzle), { onInput: (i) => inputs.push(i) });
        for (const [x, y] of [[20, 200], [380, 200], [200, 20], [200, 380]]) {
            send('pointerdown', 1, 200, 200);
            send('pointerdown', 2, x, y);
            send('pointermove', 1, 202, 200);
            send('pointercancel', 2, x, y);
            send('pointercancel', 1, 200, 200);
        }
        expect(inputs).toEqual([]);
    });
});
