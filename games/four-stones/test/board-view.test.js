import { describe, it, expect } from 'vitest';
import { render, onTap, commandText, guideText, titleArt, helpHtml } from '../public/js/board-view.js';
import { createState, legalCommands, applyTo, stoneAt, RAY } from '../public/js/rules.js';

const players = [{ isCPU: false }, { isCPU: true }];
const viewOf = (state, extra = {}) => ({ state, legal: legalCommands(state), players, you: 0, current: state.turn - 1, ...extra });
const draw = (view, options = {}) => {
    const board = {};
    render({ board, view, active: true, pick: null, hint: null, fresh: false, flip: false, ...options });
    return board.innerHTML;
};
// 押せるマスを、盤・マス・class・中の石の色にする
const cells = (html) => [...html.matchAll(/<button type="button" class="cell([^"]*)" data-act="cell" data-board="(\d)" data-pt="(\d+)"[^>]*>(.*?)<\/button>/g)]
    .map(([, cls, board, pt, inner]) => ({ cls, board: Number(board), pt: Number(pt), color: Number(inner.match(/stone c(\d)/)?.[1] ?? 0) }));
const tap = (view, pick, board, pt) => onTap(view, pick, { board: String(board), pt: String(pt) });
const stonesMatch = (state, list) => list.filter(c => c.color !== stoneAt(state, c.board, c.pt));

describe('四面押し石の盤の描画', () => {
    it('4つの盤の64マスに、局面どおりの石を描く', () => {
        const state = createState();
        const list = cells(draw(viewOf(state)));
        expect(list).toHaveLength(64);
        expect(list.filter(c => c.color)).toHaveLength(32);
        expect(stonesMatch(state, list)).toEqual([]);
        expect(list.slice(0, 4).map(c => [c.board, c.pt])).toEqual([[0, 0], [0, 1], [0, 2], [0, 3]]);
    });

    it('反転すると盤とマスの並びが逆になり、石の色は局面と合ったまま', () => {
        const state = createState();
        const list = cells(draw(viewOf(state), { flip: true }));
        expect([list[0].board, list[0].pt]).toEqual([3, 15]);
        expect(stonesMatch(state, list)).toEqual([]);
    });

    it('石、行き先、2つ目の石の順に押すと、合法な手になる', () => {
        const view = viewOf(createState());
        const want = view.legal[0];
        const first = tap(view, null, want.board, want.from);
        expect(cells(draw(view, { pick: first.pick })).filter(c => c.cls.includes('target')).length).toBeGreaterThan(0);
        const second = tap(view, first.pick, want.board, RAY[want.from][want.dir][want.dist - 1]);
        expect(second.pick).toEqual({ board: want.board, from: want.from, dir: want.dir, dist: want.dist });
        expect(guideText(view, second.pick, false)).toContain('矢印の石');
        expect(tap(view, second.pick, want.board2, want.from2).command).toEqual(want);
    });

    it('動かせない所を押すと断り、選んだ石をもう一度押すと選び直せる', () => {
        const view = viewOf(createState());
        expect(tap(view, null, 0, 0).error).toBeTruthy();
        const { pick } = tap(view, null, view.legal[0].board, view.legal[0].from);
        expect(tap(view, pick, pick.board, pick.from)).toEqual({ pick: null });
    });

    it('直前の手とヒントの印が付き、手の説明の文が出る', () => {
        const state = createState();
        const [command] = legalCommands(state);
        const view = viewOf(applyTo(state, command), { lastMove: { command } });
        const list = cells(draw(view, { fresh: true, hint: view.legal[0] }));
        expect(stonesMatch(view.state, list)).toEqual([]);
        expect(list.filter(c => c.cls.includes('last'))).toHaveLength(2);
        expect(list.filter(c => c.cls.includes('recommended'))).toHaveLength(4);
        expect(commandText(view, view.legal[0], false)).not.toContain('undefined');
    });

    it('石が少ない終局の盤と、遊び方・タイトルの絵も描ける', () => {
        const state = { ...createState(), b: [[0, 0, 1 << 13, 0], [0, 0, 0, 0]], winner: 1 };
        const list = cells(draw(viewOf(state), { active: false }));
        expect(list.filter(c => c.color).map(c => [c.board, c.pt])).toEqual([[2, 13]]);
        expect(titleArt() + helpHtml()).not.toContain('undefined');
    });
});
