import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { newGame, setPosition, snapshot, players } from './helpers.js';

describe('進行', () => {
    it('先手は席0。選べるのは自分の側の、種のある穴だけ', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.moves()).toEqual([0, 1, 2, 3, 4, 5]);
        expect(game.applyCommand(1, { type: 'move', pit: 7 })).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(game.applyCommand(0, { type: 'move', pit: 7 })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', pit: 6 })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', pit: '1' })).toBe(false);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(game.commands).toHaveLength(0);
    });

    it('先手の席は options.firstSeat で決まる', () => {
        const game = new Game(players([false, false]), { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.moves()).toEqual([7, 8, 9, 10, 11, 12]);
    });

    it('ストアで終わると同じ人がもう一度。そうでなければ交代', () => {
        const game = newGame([false, false]);
        expect(game.applyCommand(0, { type: 'move', pit: 2 })).toBe(true);
        expect(game.current).toBe(0);
        expect(game.lastMove.extra).toBe(true);
        expect(game.applyCommand(0, { type: 'move', pit: 0 })).toBe(true);
        expect(game.current).toBe(1);
        expect(game.applyCommand(0, { type: 'move', pit: 1 })).toBe(false);
    });

    it('取ると、出来事と履歴に残る', () => {
        const game = setPosition(newGame([false, false]), [1, 0, 0, 0, 0, 5, 0, 0, 2, 0, 0, 3, 0, 0], 0);
        game.applyCommand(0, { type: 'move', pit: 0 });
        const move = game.events.at(-1);
        expect(move.type).toBe('move');
        expect(move.captured).toEqual({ pit: 1, from: 11, count: 4 });
        expect(move.before).toEqual([1, 0, 0, 0, 0, 5, 0, 0, 2, 0, 0, 3, 0, 0]);
        expect(game.logs.at(-1)).toContain('4個を取る');
    });

    it('側が空になったら終わり。残りは持ち主のストアへ。勝者が決まり、そのあとは操作できない', () => {
        const game = setPosition(newGame([false, false]), [0, 0, 0, 0, 0, 1, 20, 0, 0, 0, 0, 0, 3, 5], 0);
        expect(game.applyCommand(0, { type: 'move', pit: 5 })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.scores()).toEqual([21, 8]);
        expect(game.winner).toBe(0);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(0, { type: 'move', pit: 0 })).toBe(false);
    });

    it('同じ数なら引き分け', () => {
        const game = setPosition(newGame([false, false]), [0, 0, 0, 0, 0, 1, 23, 0, 0, 0, 0, 0, 0, 24], 0);
        game.applyCommand(0, { type: 'move', pit: 5 });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
    });

    it('CPU 同士で最後まで進み、種は48個のまま', () => {
        const game = new Game(players([true, true]));
        let steps = 0;
        while (!game.isOver() && steps++ < 200) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.board.reduce((s, n) => s + n, 0)).toBe(48);
        expect(game.scores()[0] + game.scores()[1]).toBe(48);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態に戻る', () => {
        const game = new Game(players([true, true]), { firstSeat: 1 });
        while (!game.isOver()) runCpuStep(game);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('通らない記録は例外にする', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 1, command: { type: 'move', pit: 7 } }])).toThrow();
    });

    it('途中までの記録でも再現できる', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, { type: 'move', pit: 2 });
        game.applyCommand(0, { type: 'move', pit: 0 });
        game.applyCommand(1, { type: 'move', pit: 8 });
        const again = Game.replay(game.players, game.options, game.persist().commands);
        expect(again.board).toEqual(game.board);
        expect(again.current).toBe(game.current);
        expect(again.ply).toBe(3);
    });
});

describe('穴の数と石の数', () => {
    it.each([[4, 3], [6, 5], [8, 4]])('%i穴・%i個：CPU どうしで最後まで進み、石の数が変わらず、記録から再現できる', (pits, seeds) => {
        const game = new Game([{ name: 'A', isCPU: true, cpuLevel: 'normal' }, { name: 'B', isCPU: true, cpuLevel: 'normal' }], { pits, seeds });
        expect(game.board.length).toBe(pits * 2 + 2);
        for (let i = 0; i < 300 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.scores()[0] + game.scores()[1]).toBe(pits * 2 * seeds);
        expect(Game.replay(game.players, game.persist().options, game.commands).board).toEqual(game.board);
    });

    it('既定の値は記録に入れない。知らない値は断る', () => {
        const players = [{ name: 'A' }, { name: 'B' }];
        expect(new Game(players, { pits: 6, seeds: 4 }).persist().options).toEqual({});
        expect(() => new Game(players, { pits: 5 })).toThrow();
    });
});
