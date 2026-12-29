import { describe, it, expect } from 'vitest';
import { normalizeLevel, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it.each(['easy', 'normal', 'strong'])('%s どうしで最後まで進み、記録から同じ局面になる', (level) => {
        const { game } = playMatch({ profiles: [level, level, level], seed: 7 });
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.winners).toEqual(game.winners);
        expect(back.logs).toEqual(game.logs);
    }, 60000);

    it('同じ局面では、同じ手を選ぶ', () => {
        const make = () => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 3 });
        const a = make();
        const b = make();
        for (let i = 0; i < 20; i++) {
            runCpuStep(a, a.actors()[0], PROFILES.strong);
            runCpuStep(b, b.actors()[0], PROFILES.strong);
        }
        expect(a.commands).toEqual(b.commands);
    });

    it('つよいは、全部の人数と勝負の形で最後まで進む', () => {
        const light = { ...PROFILES.strong, search: { ...PROFILES.strong.search, rollouts: 100 } };
        for (const count of [2, 3, 4]) {
            for (const wins of ['1', '3']) {
                const players = Array.from({ length: count }, (_, i) => ({ name: `c${i}`, isCPU: true }));
                const game = new Game(players, { seed: count, wins });
                for (let i = 0; i < 5000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], light)).toBe(true);
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 20, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 20, profiles: ['normal', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1]);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    }, 60000);
});
