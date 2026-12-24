import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('?')).toBe('normal');
        expect(normalizeLevel('hard')).toBe('strong');
    });

    it.each(['easy', 'normal', 'strong'])('記録からの再現：%s どうしで最後まで進み、同じ局面になる', (level) => {
        for (const seed of [7, 8, 9]) {
            const game = playMatch({ profiles: [level, level, level], seed });
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const back = Game.replay(saved.players, saved.options, saved.commands);
            expect(back.winners).toEqual(game.winners);
            expect(back.logs).toEqual(game.logs);
        }
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 600, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 600, profiles: ['normal', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1]);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    });
});
