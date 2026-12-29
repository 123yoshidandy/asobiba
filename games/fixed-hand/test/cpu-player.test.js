import { describe, it, expect } from 'vitest';
import { normalizeLevel, runCpuStep, PROFILES, SEARCH } from '../public/js/cpu-player.js';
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
        const make = () => new Game(['a', 'b', 'c'].map(name => ({ name, isCPU: true })), { seed: 3 });
        const a = make();
        const b = make();
        for (let i = 0; i < 20; i++) {
            runCpuStep(a, a.actors()[0], PROFILES.strong);
            runCpuStep(b, b.actors()[0], PROFILES.strong);
        }
        expect(a.commands).toEqual(b.commands);
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 9, profiles: ['strong', 'normal', 'normal'] });
        const normal = runMatches({ games: 12, profiles: ['normal', 'easy', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1]);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    }, 60000);
});

describe('読む量', () => {
    it('つよいはヒントより多く読み、ヒントの量は変えない', () => {
        expect(SEARCH).toEqual({ candidates: 7, rollouts: 280 });
        expect(PROFILES.hint.search).toBeUndefined();
        expect(PROFILES.strong.search.rollouts).toBeGreaterThan(SEARCH.rollouts);
        expect(PROFILES.strong.search.candidates).toBeGreaterThan(SEARCH.candidates);
    });
});
