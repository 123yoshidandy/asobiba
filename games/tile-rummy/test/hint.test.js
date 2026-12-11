import { describe, it, expect } from 'vitest';
import { suggest, runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, setup, send } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it('番でない席には、手を返さない', () => {
        const game = makeGame(3);
        expect(suggest(game, 1)).toBe(null);
    });

    it('返す手は、そのまま通る', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const game = makeGame(seed, { count: 2, cpu: true });
            let steps = 0;
            while (!game.isOver() && steps++ < 400) {
                const seat = game.turn;
                const command = suggest(game, seat);
                expect(command).toBeTruthy();
                expect(send(game, seat, command), `seed ${seed} 手${steps}: ${game.lastError}`).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        }
    });

    it('組める手があれば引かずに、それを出す', () => {
        const game = makeGame(1);
        setup(game, { hands: [['R10a', 'R11a', 'R12a', 'B2a', 'G9a'], ['O1a', 'O5a', 'B8a']], stock: ['G1a', 'G2a'] });
        const command = suggest(game, 0);
        expect(command.type).toBe('play');
        expect(command.table.flat().sort()).toEqual(['R10a', 'R11a', 'R12a']);
    });

    it('出せる組がなければ、引く', () => {
        const game = makeGame(1);
        setup(game, { hands: [['R1a', 'B5a', 'G9a', 'O13a'], ['O1a', 'O5a', 'B8a']], stock: ['G1a', 'G2a'] });
        expect(suggest(game, 0)).toEqual({ type: 'draw' });
    });

    it('CPU の強さごとの手も、通る（通らなければ引く）', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = makeGame(7, { count: 3, cpu: true });
            let steps = 0;
            while (!game.isOver() && steps++ < 600) {
                const seat = cpuActors(game)[0];
                expect(runCpuStep(game, seat, PROFILES[level])).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        }
    });
});
