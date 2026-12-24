import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, undo, setsOf } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { suggest } from '../public/js/hint.js';
import adapter from '../public/js/race-adapter.js';
import { normalizeStats, recordGame } from '../public/js/stats.js';

const cardsOf = (game) => [...game.stock, ...game.sets.flat(), ...game.tableau.flatMap(p => [...p.down, ...p.up])];

describe('7列の小型版', () => {
    it('52枚を7列に三角に配る。10列の局面は変わらない', () => {
        const game = createGame({ seed: 1, small: true });
        expect(game.tableau.map(p => p.down.length + p.up.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(game.stock).toHaveLength(24);
        expect(new Set(cardsOf(game)).size).toBe(52);
        expect(setsOf(game)).toBe(4);
        expect(createGame({ seed: 1 }).small).toBeUndefined();
        applyCommand(game, { type: 'deal' });
        expect(game.stock).toHaveLength(17);
        expect(replay(game)).toEqual(game);
        expect(undo(game).stock).toHaveLength(24);
    });

    it('ソルバーの手順で、4組そろえて上がれる', () => {
        for (let seed = 1; seed < 100; seed++) {
            const game = createGame({ seed, small: true });
            const hint = suggest(game);
            const result = solve(game, { maxNodes: 30000 });
            if (result.status !== 'solved') continue;
            expect(hint.command).toBeTruthy();
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
            expect(game.sets).toHaveLength(4);
            return;
        }
        throw new Error('解ける配置がなかった');
    });

    it('部屋の CPU は最後まで進み、記録は分ける', () => {
        const settings = adapter.settings.validate({ suits: 4, minutes: 10, small: 1 });
        const game = adapter.create({ seed: 3, settings });
        let steps = 0;
        while (adapter.cpu.step(game, { level: 'normal', random: () => 0.9 }) !== false && steps < 3000) steps++;
        expect(steps).toBeLessThan(3000);
        expect(adapter.replay({ seed: 3, settings, log: adapter.logOf(game) }).tableau).toEqual(game.tableau);
        expect(adapter.measure(game).total).toBe(4);
        const stats = normalizeStats(null);
        recordGame(stats, 1, { won: true, moves: 60, ms: 1000, score: 800, small: true });
        expect(stats.free[1].played).toBe(0);
        expect(normalizeStats(JSON.parse(JSON.stringify(stats))).free['s-1'].won).toBe(1);
    });
});
