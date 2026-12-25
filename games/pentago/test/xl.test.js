import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const names = [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }];
const xl = (options = {}) => new Game(names, { xl: true, ...options });
const move = (game, sq, quad = 8, dir = 'cw') => game.applyCommand(game.current, { type: 'move', sq, quad, dir });

describe('4人の盤（9×9）', () => {
    it('81マス・小盤9つで、黒・白・赤・青の順に打つ', () => {
        const game = xl({ firstSeat: 2 });
        expect(game.board).toHaveLength(81);
        expect([2, 3, 0, 1].map(seat => game.seatColor(seat))).toEqual([1, 2, 3, 4]);
        expect(game.current).toBe(2);
        expect(move(game, 0, 4)).toBe(true);
        expect(game.current).toBe(3);
        expect(move(game, 1, 9)).toBe(false);
        expect(move(game, 81)).toBe(false);
    });

    it('回したあとに5つ並んだ色がすべて勝つ', () => {
        const game = xl();
        [9, 10, 11, 12].forEach(sq => { game.board[sq] = 3; });
        [18, 19, 20, 21, 22].forEach(sq => { game.board[sq] = 4; });
        game.board[13] = 3;
        expect(move(game, 0)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.draw]).toEqual([null, false]);
        const view = createGameView(game, 0);
        expect(view.winners).toEqual([2, 3]);
        expect(view.byRotation).toBe(true);
        expect(definition.result(game)).toEqual({ winners: [2, 3] });
    });

    it('2人の盤の設定・ビューは今までと同じで、設定のない部屋は2人の盤', () => {
        const two = definition.create({ players: names.slice(0, 2), settings: {} });
        const view = createGameView(two, 0);
        expect(view.xl).toBeUndefined();
        expect(view.winners).toBeUndefined();
        expect(two.board).toHaveLength(36);
        expect(Object.keys(view.counts).sort()).toEqual(['black', 'empty', 'white']);
    });

    it('部屋の人数は盤の人数にそろえる。4人の盤は持ち時間なし', () => {
        const lobby = (count, settings) => ({ players: names.slice(0, count), settings });
        expect(definition.canStart(lobby(2, {}))).toBe(null);
        expect(definition.canStart(lobby(4, {}))).toBeTruthy();
        expect(definition.canStart(lobby(4, { board: 'xl' }))).toBe(null);
        expect(definition.canStart(lobby(3, { board: 'xl' }))).toBeTruthy();
        expect(definition.canStart(lobby(4, { board: 'xl', clock: '5m' }))).toBeTruthy();
        expect(definition.leaveEffect({ board: 'xl' })).toBe('cpu');
        expect(definition.leaveEffect({})).toBe('lose');
    });

    it('CPU どうしで最後まで進み、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(names.map(p => ({ ...p, isCPU: true, cpuLevel: level })), { xl: true });
            for (let i = 0; i < 81 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).board).toEqual(game.board);
        }
    });
});
