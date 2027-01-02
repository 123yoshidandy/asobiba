// 2本目の指が盤に触れても、1本目の指の操作が変わらないこと
import { describe, it, expect, vi } from 'vitest';
import game from '../public/js/game.js';
import { render } from '../public/js/puzzles/number-trail/render.js';

const nodes = vi.hoisted(() => []);
vi.mock('../public/js/puzzles/common/dom.js', async (original) => {
    const node = (tag, attrs = {}) => {
        const on = {};
        const box = () => {
            const [, , w, h] = (attrs.viewBox ?? '0 0 1 1').split(' ').map(Number);
            return { left: 0, top: 0, width: 400, height: 400 * h / w };
        };
        const item = {
            tag, attrs, on, style: { setProperty() {} }, dataset: {},
            addEventListener: (type, f) => { on[type] = f; }, append() {}, replaceChildren() {}, setAttribute() {}, remove() {},
            setPointerCapture() {}, querySelectorAll: () => [], getClientRects: () => [],
            classList: { add() {}, remove() {}, toggle() {} }, getBoundingClientRect: box
        };
        nodes.push(item);
        return item;
    };
    return { ...await original(), injectStyle() {}, el: node, svg: node, observeSize: () => () => {} };
});
globalThis.document = { addEventListener() {}, removeEventListener() {}, querySelector: () => null };

// 盤の座標（viewBox の単位）で指を動かす
const send = (target, type, pointerId, x, y, more = {}) => {
    const [minX, minY, w] = target.attrs.viewBox.split(' ').map(Number);
    const k = 400 / w;
    target.on[type]?.({ type, pointerId, isPrimary: pointerId === 1, clientX: (x - minX) * k, clientY: (y - minY) * k, button: 0, preventDefault() {}, ...more });
};
const board = () => nodes.findLast(n => n.tag === 'svg');
const start = (seed = 1) => {
    const puzzle = game.type.generate(seed, 'easy');
    const state = game.type.initialState(puzzle);
    const onInput = vi.fn();
    render({ replaceChildren() {} }, puzzle, state, { onInput });
    return { puzzle, state, onInput };
};

describe('指を区別する', () => {
    it('なぞっている間に2本目の指が数字を押しても、道は続く', () => {
        const { puzzle, state, onInput } = start();
        const size = puzzle.size;
        const cells = state.values.map((_, i) => i);
        const near = (a, b) => Math.abs((a % size) - (b % size)) + Math.abs(Math.floor(a / size) - Math.floor(b / size)) === 1;
        const a = cells.find(i => state.values[i] && !state.values.includes(state.values[i] + 1) && state.values[i] < size * size && cells.some(j => !state.values[j] && near(i, j)));
        const next = cells.find(j => !state.values[j] && near(a, j));
        const other = cells.find(i => state.values[i] && i !== a && !near(i, next));
        const at = cell => [(cell % size) + 0.5, Math.floor(cell / size) + 0.5];
        send(board(), 'pointerdown', 1, ...at(a));
        send(board(), 'pointerdown', 2, ...at(other));
        send(board(), 'pointermove', 1, ...at(next));
        expect(onInput.mock.calls).toEqual([[{ type: 'set', cell: next, value: state.values[a] + 1 }]]);
    });
});
