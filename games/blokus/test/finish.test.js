import { describe, it, expect } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { placeProblem, canPlaceCells } from '../public/js/game.js';
import { newGame, players, paint } from './helpers.js';

describe('置けない理由', () => {
    it('最初の1個は角を覆う', () => {
        const { board } = newGame();
        expect(placeProblem(board, 0, [[5, 5]], true)).toBe('角のマスを覆います');
        expect(placeProblem(board, 0, [[0, 0]], true)).toBeNull();
    });

    it('重なり・辺の接し・角の離れを見分ける', () => {
        const game = newGame();
        paint(game, 0, 0, ['B']);
        expect(placeProblem(game.board, 0, [[0, 0]], false)).toBe('重なっています');
        expect(placeProblem(game.board, 0, [[20, 0]], false)).toBe('重なっています');
        expect(placeProblem(game.board, 0, [[1, 0]], false)).toBe('辺が接しています');
        expect(placeProblem(game.board, 0, [[5, 5]], false)).toBe('角で接していません');
        expect(placeProblem(game.board, 0, [[1, 1]], false)).toBeNull();
        expect(canPlaceCells(game.board, 0, [[1, 1]], false)).toBe(true);
    });
});

describe('結果まで進む', () => {
    const setup = () => ({ players: players(4), options: { seed: 3, startPlayer: 0 } });

    it('自分の色が残っているうちは使えない', () => {
        const controller = new LocalGameController(setup());
        expect(controller.canFastForward()).toBe(false);
        expect(controller.fastForward()).toBe(false);
        expect(controller.game.commands).toHaveLength(0);
    });

    it('自分の色が置けなくなったら、終局まで進める', () => {
        const controller = new LocalGameController(setup());
        const { game } = controller;
        game.colors[0].out = true;
        game.current = 1;
        expect(controller.canFastForward()).toBe(true);
        expect(controller.fastForward()).toBe(true);
        expect(game.isOver()).toBe(true);
        controller.stop();
    });
});
