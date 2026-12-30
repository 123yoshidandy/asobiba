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

    it.each([2, 4, 5])('つよいだけの%i人戦が最後まで進む', (n) => {
        const { game } = playMatch({ profiles: Array(n).fill('strong'), seed: 11 });
        expect(game.isOver()).toBe(true);
    }, 60000);

    it('つよいは、これから振る目と札の山を見ない', () => {
        const make = () => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 5 });
        const a = make();
        const b = make();
        a.applyCommand(a.turn, { type: 'roll' });
        b.applyCommand(b.turn, { type: 'roll' });
        b.deck.reverse();
        b.random = () => 0;
        runCpuStep(a, a.turn, PROFILES.strong);
        runCpuStep(b, b.turn, PROFILES.strong);
        expect(a.commands).toEqual(b.commands);
    });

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

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 12, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 20, profiles: ['normal', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1]);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    }, 60000);
});
