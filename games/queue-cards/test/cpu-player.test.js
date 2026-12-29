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

    it('つよいは、ほかの人の手札と山札の並びが違っても、同じ手を選ぶ', () => {
        const names = ['a', 'b', 'c'].map(name => ({ name, isCPU: true }));
        const game = new Game(names, { seed: 8 });
        for (let i = 0; i < 80 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            if (i % 4 === 0 || game.phase === 'keep') {
                const copy = () => Game.replay(names, game.options, game.commands);
                const other = copy();
                const others = other.players.filter(p => p.id !== seat);
                const pool = [...other.deck, ...others.flatMap(p => p.hand)].reverse();
                others.forEach(p => { p.hand = pool.splice(0, p.hand.length); });
                other.deck = pool;
                const original = copy();
                runCpuStep(original, seat, PROFILES.strong);
                runCpuStep(other, seat, PROFILES.strong);
                expect(other.commands.at(-1)).toEqual(original.commands.at(-1));
            }
            runCpuStep(game, seat, PROFILES.hint);
        }
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 10, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 20, profiles: ['normal', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1]);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    }, 60000);
});
