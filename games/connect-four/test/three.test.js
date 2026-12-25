import { describe, it, expect } from 'vitest';
import Game, { normalizeOptions } from '../public/js/game.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { reviewView } from '../public/js/review.js';
import definition from '../server/src/game-definition.js';

const humans = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
const drop = (game, col) => game.applyCommand(game.turnSeat(), { type: 'drop', col });

describe('3人の四目並べ', () => {
    it('9×7の盤に、赤・黄・緑の順で打つ', () => {
        const game = new Game(humans, { three: true, size: '5x4', firstSeat: 2 });
        expect(game.options).toEqual({ three: true, firstSeat: 2 });
        expect(game.board).toHaveLength(63);
        expect(game.turnSeat()).toBe(2);
        drop(game, 0);
        expect(game.turnSeat()).toBe(0);
        drop(game, 0);
        drop(game, 0);
        expect([game.board[54], game.board[45], game.board[36]]).toEqual([1, 2, 3]);
        expect(game.turnSeat()).toBe(2);
    });

    it('最初に4つ並べた人の勝ち。見返しは3色で戻る', () => {
        const game = new Game(humans, { three: true });
        for (const col of [0, 0, 8, 1, 1, 8, 2, 2, 8, 3]) expect(drop(game, col)).toBe(true);
        expect(game.winner).toBe(0);
        const view = createGameView(game, 1);
        expect(reviewView(view, 3).board.filter(Boolean)).toHaveLength(3);
        expect(reviewView(view, 3).board[62]).toBe(3);
    });

    it('ほかの遊び方とは同時に使えない', () => {
        for (const extra of ['misere', 'pop', 'sides', 'coop']) expect(() => normalizeOptions({ three: true, [extra]: true })).toThrow();
    });

    it('CPU どうしが最後まで進み、記録から再現できる', () => {
        for (const cpuLevel of ['easy', 'normal', 'strong']) {
            const game = new Game(humans.map(p => ({ ...p, isCPU: true, cpuLevel })), { three: true });
            for (let n = 0; n < 63 && !game.isOver(); n++) runCpuStep(game);
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).winner).toBe(game.winner);
        }
    });

    it('ヒントは、次の人の4つ目を止める', () => {
        const game = new Game(humans, { three: true });
        for (const col of [0, 8, 8, 1, 7, 7, 2, 7]) drop(game, col);
        // 緑の番で、次は赤。赤は4列目に落とすと4つになる
        expect(suggest(game, 2)).toEqual({ type: 'drop', col: 3 });
    });

    it('部屋は、ふたりと CPU の3人になる', () => {
        const settings = definition.settings.validate({ rule: 'three', team: 'coop' }, definition.settings.defaults());
        expect(settings.team).toBe('versus');
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], firstSeat: 1, settings });
        expect(game.players.map(p => p.isCPU)).toEqual([false, false, true]);
        expect(game.turnSeat()).toBe(1);
        expect(definition.leaveEffect(settings)).toBe('cpu');
        expect(definition.view(game, 0, {}).three).toBe(true);
    });

    it('部屋の記録：3人目の CPU が勝つと、ふたりとも負け', () => {
        const result = (winner) => definition.result({ three: true, winner, isOver: () => true });
        expect(result(1)).toEqual({ winners: [1] });
        expect(result(2)).toEqual({ coop: true, won: false });
        expect(result(null)).toEqual({ draw: true });
    });
});
