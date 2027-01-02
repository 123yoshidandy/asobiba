// 2本目の指が盤に触れても、1本目の指の操作が変わらないこと
import { describe, it, expect, vi } from 'vitest';
import game from '../public/js/game.js';
import { render } from '../public/js/puzzles/peg-solitaire/render.js';
import { COLS, boardInfo, pegsOf, legalMoves } from '../public/js/puzzles/peg-solitaire/logic.js';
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
    it('駒を引いている間に2本目の指がほかの駒に触れても、引いた駒が飛ぶ', () => {
        const { puzzle, onInput } = start();
        const moves = legalMoves(puzzle.board, pegsOf(puzzle));
        const info = boardInfo(puzzle.board);
        const first = moves[0];
        const other = info.cells.find(c => c !== first.from && c !== first.to && c !== first.over);
        const rows = Math.floor(Math.max(...info.cells) / COLS) + 1;
        const at = (cell) => {
            const r = Math.floor(cell / COLS);
            const c = cell % COLS;
            const [, , w, h] = board().attrs.viewBox.split(' ').map(Number);
            const rowStep = rows > 1 ? (h - 1) / (rows - 1) : 1;
            return [c + 0.5 + (info.triangle ? (rows - 1 - r) / 2 : 0), r * rowStep + 0.5];
        };
        send(board(), 'pointerdown', 1, ...at(first.from));
        send(board(), 'pointerdown', 2, ...at(other));
        send(board(), 'pointerup', 2, ...at(other));
        send(board(), 'pointerup', 1, ...at(first.to));
        expect(onInput.mock.calls).toEqual([[{ from: first.from, to: first.to }]]);
    });
});
