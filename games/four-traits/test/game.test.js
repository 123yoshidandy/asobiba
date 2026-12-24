import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, reachNotice } from '../public/js/game-view.js';
import { newGame, give, place, play, snapshot, players, DRAW_BOARD } from './helpers.js';

describe('進め方', () => {
    it('先攻が渡し、相手が置いて、次を渡す', () => {
        const game = newGame();
        expect(game.step()).toBe('give');
        expect(give(game, 3)).toBe(true);
        expect([game.current, game.step(), game.hand]).toEqual([1, 'place', 3]);
        expect(place(game, 0)).toBe(true);
        expect([game.current, game.step(), game.board[0]]).toEqual([1, 'give', 3]);
    });

    it('通らない操作は断り、状態を変えない', () => {
        const game = play(newGame(), [[0, 0]]);
        give(game, 1);
        const before = snapshot(game);
        expect(give(game, 2)).toBe(false);
        expect(place(game, 0)).toBe(false);
        expect(place(game, 16)).toBe(false);
        expect(game.applyCommand(1 - game.current, { type: 'place', to: 5 })).toBe(false);
        expect(game.applyCommand(game.current, { type: 'pass' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('使った駒は渡せない', () => {
        const game = play(newGame(), [[4, 2]]);
        expect(give(game, 4)).toBe(false);
        expect(game.legal().pieces).toHaveLength(15);
    });

    it('そろえたら、置いた人の勝ち', () => {
        const game = play(newGame(), [[0, 0], [1, 1], [2, 2]]);
        give(game, 3);
        const placer = game.current;
        expect(place(game, 3)).toBe(true);
        expect([game.winner, game.reason]).toEqual([placer, 'line']);
        expect(game.winCells).toEqual([0, 1, 2, 3]);
        expect(game.actors()).toEqual([]);
        expect(give(game, 5)).toBe(false);
    });

    it('2×2 の設定', () => {
        const turns = [[0, 0], [1, 1], [2, 4], [3, 5]];
        expect(play(newGame([false, false]), turns).isOver()).toBe(false);
        expect(play(newGame([false, false], { square: true }), turns).winCells).toEqual([0, 1, 4, 5]);
    });

    it('16個を置いてそろわなければ引き分け', () => {
        const game = play(newGame(), DRAW_BOARD.map((piece, cell) => [piece, cell]));
        expect([game.isOver(), game.winner, game.reason]).toEqual([true, null, 'full']);
    });
});

describe('記録からの再現', () => {
    it('保存した内容から同じ局面になる。設定のない保存は、四角なし・席0が先攻', () => {
        const game = play(newGame([false, false], { square: true, firstSeat: 1 }), [[0, 0], [9, 7]]);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        const plain = new Game(players(), {});
        expect([plain.square, plain.current]).toEqual([false, 0]);
    });
});

describe('ビュー', () => {
    it('公開の情報だけで、書き換えてもゲームは変わらない。置けばそろう場所を知らせる', () => {
        const game = play(newGame(), [[0, 0], [1, 1], [2, 2]]);
        give(game, 3);
        const view = createGameView(game, game.current);
        expect(view.hand).toBe(3);
        expect(view.left).toHaveLength(12);
        expect(reachNotice(view)).toContain('そろえられる');
        expect(reachNotice(createGameView(game, 1 - game.current))).toBe('');
        view.board[5] = 1;
        expect(game.board[5]).toBe(-1);
    });
});
