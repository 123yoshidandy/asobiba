import { describe, it, expect } from 'vitest';
import { newState, fromCells, copyState, play, genMoves, evaluateX, scoreMoves, mcts, WIN } from '../public/js/engine.js';
import { createRandom } from '../public/js/random.js';
import { X, O, legalMoves, computeOwners } from '../public/js/rules.js';
import { newGame, cellsOf } from './helpers.js';

const sortedMoves = (state) => {
    const buf = new Int8Array(81);
    const n = genMoves(state, buf);
    return Array.from(buf.subarray(0, n)).sort((a, b) => a - b);
};

describe('読みの部品と、ルール（rules.js・game.js）が同じ答えを出す', () => {
    it('ランダムな試合で、打てる手・持ち主・勝敗が毎手一致する', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const random = createRandom(seed);
            const game = newGame([false, false]);
            const state = newState();
            while (!game.isOver()) {
                expect(sortedMoves(state), `seed ${seed} ply ${game.ply}`).toEqual(game.moves());
                const moves = game.moves();
                const sq = moves[Math.floor(random() * moves.length)];
                game.applyCommand(game.current, { type: 'place', sq });
                const over = play(state, sq);
                expect(Array.from(state.own)).toEqual(game.owners);
                expect(over).toBe(game.isOver() ? (game.winner === null ? 3 : game.winner === 0 ? 1 : 2) : 0);
            }
        }
    });

    it('fromCells は、途中の盤と送り先から同じ局面を作る', () => {
        const cells = cellsOf({ 0: 'XXX......', 4: 'XO.O.....', 8: 'OO.......' });
        const state = fromCells(cells, X, 4);
        expect(Array.from(state.own)).toEqual(computeOwners(cells));
        expect(sortedMoves(state)).toEqual(legalMoves(cells, computeOwners(cells), 4));
        // 送り先が取られた小盤なら、どこでもよい
        expect(fromCells(cells, X, 0).next).toBe(-1);
    });

    it('copyState は独立した複製を作る', () => {
        const a = fromCells(cellsOf({ 4: 'X........' }), O, 4);
        const b = copyState(newState(), a);
        play(b, 4 * 9 + 1);
        expect(a.x[4]).toBe(1);
        expect(b.o[4]).toBe(2);
    });
});

describe('評価と読み', () => {
    it('勝ちは WIN、取った小盤が多い方が高い。朱と藍で反対になる', () => {
        const x = fromCells(cellsOf({ 0: 'XXX......', 4: 'XXX......', 8: 'XXX......' }), O, -1);
        expect(evaluateX(x)).toBe(WIN);
        const mine = fromCells(cellsOf({ 0: 'XXX......' }), O, -1);
        const theirs = fromCells(cellsOf({ 0: 'OOO......' }), X, -1);
        expect(evaluateX(mine)).toBeGreaterThan(0);
        expect(evaluateX(theirs)).toBeLessThan(0);
    });

    it('2手読み：打てる手の全部に点を付ける', () => {
        const state = fromCells(cellsOf({ 4: 'X...O....' }), X, 4);
        const list = scoreMoves(state, 2);
        expect(list.map(m => m.sq).sort((a, b) => a - b)).toEqual(sortedMoves(state));
    });

    it('MCTS：同じ乱数なら同じ結果。一手で勝てるなら、それを返す', () => {
        const cells = cellsOf({ 0: 'XXX......', 4: 'XXX......', 8: 'XX.OO....' });
        const state = fromCells(cells, X, 8);
        expect(mcts(state, 200, createRandom(1)).scored[0].sq).toBe(8 * 9 + 2);
        const open = fromCells(cellsOf({ 4: 'X...O....' }), X, 4);
        expect(mcts(open, 300, createRandom(5))).toEqual(mcts(open, 300, createRandom(5)));
    });
});
