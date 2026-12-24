import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { blockedReason } from '../public/js/rules.js';
import { newGame, boardOf, sq, move } from './helpers.js';

describe('動かせない理由', () => {
    const board = boardOf(11, [[0, 3], [0, 5]], [], [5, 0]);

    it('斜め・飛び越え・王だけのマスを言い分ける', () => {
        expect(blockedReason(board, 11, sq([0, 3]), sq([1, 4]))).toBe('縦か横にだけ動けます');
        expect(blockedReason(board, 11, sq([0, 3]), sq([0, 7]))).toBe('駒は飛び越せません');
        expect(blockedReason(board, 11, sq([0, 3]), sq([0, 0]))).toBe('角と玉座に止まれるのは王だけです');
    });
});

describe('引き分けが近い知らせ', () => {
    it('ビューに、今の局面が出た回数を載せる', () => {
        const game = newGame([false, false]);
        expect(createGameView(game, 0).repeat).toBe(1);
        move(game, sq([0, 3]), sq([2, 3]));
        move(game, sq([4, 4]), sq([4, 3]));
        move(game, sq([2, 3]), sq([0, 3]));
        move(game, sq([4, 3]), sq([4, 4]));
        expect(createGameView(game, 0).repeat).toBe(2);
    });
});
