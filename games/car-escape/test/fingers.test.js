// 2本目の指が盤に触れても、1本目の指の操作が変わらないこと
import { describe, it, expect, vi } from 'vitest';
import game from '../public/js/game.js';
import { render } from '../public/js/puzzles/car-escape/render.js';
import { startPositions, reachable, carCells, SIZE } from '../public/js/puzzles/car-escape/logic.js';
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
    it('車を引いている間に2本目の指を離しても、動きは確定しない', () => {
        const { puzzle, onInput } = start();
        const { cars } = puzzle;
        const positions = startPositions(cars);
        const car = cars.findIndex((c, i) => reachable(cars, positions, i).length > 0);
        const to = reachable(cars, positions, car)[0];
        const cell = carCells(cars[car], positions[car])[0];
        const x = (cell % SIZE) + 0.5;
        const y = Math.floor(cell / SIZE) + 0.5;
        const delta = to - positions[car];
        const [tx, ty] = cars[car][3] ? [x, y + delta] : [x + delta, y];
        send(board(), 'pointerdown', 1, x, y);
        send(board(), 'pointermove', 1, tx, ty);
        send(board(), 'pointerdown', 2, -0.1, -0.1);
        send(board(), 'pointerup', 2, -0.1, -0.1);
        expect(onInput).not.toHaveBeenCalled();
        send(board(), 'pointerup', 1, tx, ty);
        expect(onInput.mock.calls).toEqual([[{ car, to }]]);
    });
});
