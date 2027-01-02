// 2本目の指が盤に触れても、1本目の指の操作が変わらないこと
import { describe, it, expect, vi } from 'vitest';
import game from '../public/js/game.js';
import { render } from '../public/js/puzzles/domino-lines/render.js';
import { layout } from '../public/js/puzzles/domino-lines/logic.js';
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
    it('なぞっている間の2本目の指では、線を引かない', () => {
        const { puzzle, onInput } = start();
        const { w, edges } = layout(puzzle.n);
        const side = (Number(board().attrs.viewBox.split(' ')[2]) - 8) / w;
        const at = cell => [((cell % w) + 0.5) * side, (Math.floor(cell / w) + 0.5) * side];
        const far = w * 2 + 2;
        send(board(), 'pointerdown', 1, ...at(0));
        send(board(), 'pointerdown', 2, at(far)[0] + side / 2, at(far)[1]);
        send(board(), 'pointerup', 2, at(far)[0] + side / 2, at(far)[1]);
        expect(onInput).not.toHaveBeenCalled();
        send(board(), 'pointerup', 1, ...at(1));
        const index = edges.findIndex(([i, j]) => i === 0 && j === 1);
        expect(onInput.mock.calls).toEqual([[{ type: 'set', index, value: 1 }]]);
    });
});
