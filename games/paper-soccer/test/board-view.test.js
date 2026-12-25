import { describe, it, expect } from 'vitest';
import { boardSvg, render, onTap, titleArt, helpHtml } from '../public/js/board-view.js';
import { createState, legalCommands, step, fieldOf, BOARD_CHOICES } from '../public/js/rules.js';

const viewOf = (state) => ({ state, legal: legalCommands(state) });
const targets = (svg) => [...svg.matchAll(/data-pt="(\d+)"[^>]*><circle class="hit" cx="(-?\d+)" cy="(-?\d+)"/g)].map(([, pt, x, y]) => [Number(pt), Number(x), Number(y)]);
const ball = (svg) => svg.match(/<circle cx="(-?\d+)" cy="(-?\d+)" r="24" fill="#fff"/).slice(1).map(Number);
const lines = (svg) => [...svg.matchAll(/<line class="path p(\d)[^"]*"/g)].map(m => Number(m[1]));
const pointOf = (board, i, flip = false) => {
    const { w, h, xOf, yOf } = fieldOf(board);
    return flip ? [(w - xOf(i)) * 100, (h - yOf(i)) * 100] : [xOf(i) * 100, yOf(i) * 100];
};

describe('紙サッカーの盤の描画', () => {
    it.each(BOARD_CHOICES)('%s：ボールは中央、引ける点はすべてその位置に押せる丸を置く', (board) => {
        const view = viewOf(createState(board));
        for (const flip of [false, true]) {
            const svg = boardSvg({ view, active: true, flip });
            expect(ball(svg)).toEqual(pointOf(board, view.state.ball, flip));
            expect(targets(svg)).toEqual(view.legal.map(({ to }) => [to, ...pointOf(board, to, flip)]));
        }
    });

    it('丸を押すとその点への手になり、ほかの点は何も起きない', () => {
        const view = viewOf(createState());
        const [{ to }] = view.legal;
        expect(onTap(view, null, { pt: String(to) })).toEqual({ command: view.legal[0] });
        expect(onTap(view, null, { pt: String(view.state.ball) })).toBeNull();
    });

    it('引いた線を持ち主の色で描き、終局では押せる丸を出さない', () => {
        let state = createState('small');
        for (let i = 0; i < 200 && !state.over; i++) state = step(state, legalCommands(state)[0]).state;
        expect(state.over).toBe(true);
        const svg = boardSvg({ view: viewOf(state), active: true, fresh: true });
        expect(lines(svg)).toEqual(state.lines.map(line => line[2]));
        expect(targets(svg)).toEqual([]);
        expect(ball(svg)).toEqual(pointOf('small', state.ball));
    });

    it('盤の要素に縦横の比を入れて描き、タイトルと遊び方の絵には押す部品がない', () => {
        const props = {};
        const board = { style: { setProperty: (name, value) => { props[name] = value; } } };
        render({ board, view: viewOf(createState()) });
        expect(Number(props['--ratio'])).toBeCloseTo(8.6 / 12.24, 3);
        expect(board.innerHTML).toContain('<svg class="grid"');
        expect(titleArt() + helpHtml()).not.toContain('data-act');
    });
});
