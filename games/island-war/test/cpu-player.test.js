import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('?')).toBe('normal');
        expect(normalizeLevel('hard')).toBe('strong');
    });

    it.each(['easy', 'normal', 'strong'])('記録からの再現：%s どうしは、どの人数・勝ち方でも終わり、同じ地図になる', (level) => {
        for (const rule of ['short', 'long']) {
            for (const count of [2, 3, 4, 5]) {
                const game = playMatch({ profiles: Array(count).fill(level), seed: 7 + count, rule });
                expect(game.isOver()).toBe(true);
                const saved = JSON.parse(JSON.stringify(game.persist()));
                const back = Game.replay(saved.players, saved.options, saved.commands);
                expect(back.winners).toEqual(game.winners);
                expect(back.armies).toEqual(game.armies);
            }
        }
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 200, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 200, profiles: ['normal', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThanOrEqual(120);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    });
});
