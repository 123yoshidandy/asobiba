import { describe, it, expect, vi } from 'vitest';
import { render as lightup } from '../public/js/puzzles/lightup/render.js';
import { render as tents } from '../public/js/puzzles/tents/render.js';
import { WHITE, EMPTY } from '../public/js/puzzles/lightup/logic.js';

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

describe('ライトアップ：2本目の指', () => {
    it('なぞりを奪わず、離しても確定しない', () => {
        const size = 4;
        const puzzle = { width: size, height: size, grid: Array(size * size).fill(WHITE) };
        const inputs = [];
        lightup({ replaceChildren() {} }, puzzle, { cells: Array(size * size).fill(EMPTY) }, { onInput: (i) => inputs.push(i) });
        send('pointerdown', 1, 50, 50);
        send('pointerdown', 2, 350, 350);
        send('pointermove', 2, 350, 350);
        send('pointerup', 2, 350, 350);
        expect(inputs).toEqual([]);
        send('pointerup', 1, 50, 50);
        expect(inputs).toHaveLength(1);
        expect(inputs[0].cells).toEqual([0]);
    });
});
describe('テント：2本目の指', () => {
    it('なぞりを奪わず、離しても確定しない', () => {
        const size = 4;
        const puzzle = { width: size, height: size, trees: [], rows: Array(size).fill(0), cols: Array(size).fill(0) };
        const inputs = [];
        tents({ replaceChildren() {} }, puzzle, { cells: Array(size * size).fill(EMPTY) }, { onInput: (i) => inputs.push(i) });
        send('pointerdown', 1, 100, 100);
        send('pointerdown', 2, 350, 350);
        send('pointermove', 2, 350, 350);
        send('pointerup', 2, 350, 350);
        expect(inputs).toEqual([]);
        send('pointerup', 1, 100, 100);
        expect(inputs).toHaveLength(1);
        expect(inputs[0].cells).toEqual([0]);
    });
});
