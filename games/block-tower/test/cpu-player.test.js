import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, normalizeLevel, chooseCommand, runCpuStep } from '../public/js/cpu-player.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('?')).toBe('normal');
        expect(normalizeLevel('hard')).toBe('strong');
    });

    it.each(['easy', 'normal', 'strong'])('記録からの再現：%s どうしで最後まで進み、同じ塔になる', (level) => {
        for (const [seed, count, height] of [[7, 2, '9'], [8, 3, '12'], [9, 4, '15']]) {
            const game = playMatch({ profiles: Array(count).fill(level), seed, height });
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const back = Game.replay(saved.players, saved.options, saved.commands);
            expect(back.winners).toEqual(game.winners);
            expect(back.tower).toEqual(game.tower);
        }
    });

    it('つよいは、手元のぶれや次の積み木のずれ（乱数とシード）が違っても、同じ手を選ぶ', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }], { seed: 5, height: '12' });
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            if (i % 4 < 2) {
                const before = chooseCommand(game, game.turn, PROFILES.strong);
                const { random, options } = game;
                game.random = () => 0.999;
                game.options = { ...options, seed: 12345 };
                expect(chooseCommand(game, game.turn, PROFILES.strong)).toEqual(before);
                game.random = random;
                game.options = options;
            }
            runCpuStep(game, game.turn, PROFILES.strong);
        }
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 16, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 60, profiles: ['normal', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThanOrEqual(13);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    });
});
