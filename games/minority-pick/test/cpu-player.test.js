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
        const make = () => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }], { seed: 3 });
        const a = make();
        const b = make();
        for (let i = 0; i < 20 && !a.isOver(); i++) {
            runCpuStep(a, a.actors()[0], PROFILES.strong);
            runCpuStep(b, b.actors()[0], PROFILES.strong);
        }
        expect(a.commands).toEqual(b.commands);
    });

    it.each([3, 5, 8])('同じ強さばかりでも、多くの問いで少数派が出る（%i人）', (count) => {
        for (const level of ['easy', 'normal', 'strong']) {
            let asked = 0;
            let split = 0;
            for (let seed = 1; seed <= 100; seed++) {
                const { game } = playMatch({ profiles: Array(count).fill(level), seed });
                asked += game.history.length;
                split += game.history.filter(h => h.winners.length > 0).length;
            }
            expect(split / asked, level).toBeGreaterThan(0.55);
        }
    }, 60000);

    it('つよいは、ふつうより多く勝つ。やさしいは勝てない', () => {
        const strong = runMatches({ games: 300, profiles: ['strong', 'normal', 'normal', 'normal', 'normal'] });
        const others = strong.wins.slice(1).reduce((a, b) => a + b, 0) / 4;
        expect(strong.wins[0]).toBeGreaterThan(others);
        const easy = runMatches({ games: 300, profiles: ['normal', 'easy', 'easy'] });
        expect(easy.wins[0]).toBeGreaterThan(easy.wins[1]);
    }, 60000);
});
