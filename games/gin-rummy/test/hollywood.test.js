import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];
const win = (game, seat, points) => game.finish({ kind: 'knock', knocker: seat, winner: seat, points, knockDW: 0, defDW: points });

describe('ハリウッド式', () => {
    it('n 回目の勝ちは 1〜n 本目に入り、決まった勝負には足さない', () => {
        const game = new Game(players, { seed: 1, target: 50, hollywood: true });
        win(game, 0, 20);
        expect(game.games.map(g => g.scores[0])).toEqual([20, 0, 0]);
        win(game, 0, 30);
        expect(game.games.map(g => g.scores[0])).toEqual([50, 30, 0]);
        expect(game.games[0].winner).toBe(0);
        win(game, 1, 10);
        expect(game.games.map(g => g.scores[1])).toEqual([0, 0, 0]); // 1本目は締め切り
        win(game, 0, 50);
        expect(game.games.map(g => g.winner)).toEqual([0, 0, 0]);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
    });

    it('CPU どうしで終局まで進み、記録から再現できる。設定がなければ今までどおり', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const game = new Game(players, { seed: 3, target: 50, hollywood: true });
            let steps = 0;
            while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(game.games.every(g => g.winner !== null)).toBe(true);
            expect(Game.replay(game.persist().players, game.options, game.commands).games).toEqual(game.games);
        }
        const plain = new Game(players, { seed: 3 });
        expect(plain.options).toEqual({ seed: 3, target: 100 });
        expect(createGameView(plain, 0).games).toBeUndefined();
    });
});
