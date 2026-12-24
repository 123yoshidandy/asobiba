import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, undo, stacksOn, cardOf, CARDS, foundationCount } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { mixSeed } from '../public/js/game.js';
import adapter from '../public/js/race-adapter.js';
import { emptyStats, recordGame, normalizeStats } from '../public/js/stats.js';

describe('ストリーツ（色違いで重ねる）', () => {
    it('色が違って1つ小さい札だけ重ねる。古い保存は同じマーク', () => {
        expect(stacksOn(cardOf(1, 6), cardOf(0, 7), 'streets')).toBe(true);
        expect(stacksOn(cardOf(3, 6), cardOf(0, 7), 'streets')).toBe(false);
        expect(stacksOn(cardOf(0, 6), cardOf(0, 7), 'streets')).toBe(false);
        expect(stacksOn(cardOf(1, 6), cardOf(0, 7))).toBe(false);
        expect(createGame({ seed: 1 }).rule).toBe('standard');
        expect(createGame({ seed: 1, rule: 'streets' }).tableau).toEqual(createGame({ seed: 1 }).tableau);
    });

    it('解き手の手順で上がれて、再現・元に戻す・対戦の記録も同じ重ね方', () => {
        let done = null;
        for (let i = 0; i < 40 && !done; i++) {
            const seed = mixSeed(20261210, i);
            const game = createGame({ seed, rule: 'streets' });
            const result = solve(game, { maxNodes: 12000 });
            if (result.status !== 'solved') continue;
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            done = game;
        }
        expect(done.won).toBe(true);
        expect(foundationCount(done)).toBe(CARDS);
        expect(replay({ seed: done.seed, rule: done.rule, commands: done.commands }).won).toBe(true);
        expect(undo(done).rule).toBe('streets');
        const settings = { minutes: 20, rule: 'streets' };
        expect(adapter.replay({ seed: done.seed, settings, log: adapter.logOf(done) }).won).toBe(true);
        expect(adapter.create({ seed: 3, settings }).rule).toBe('streets');
        expect(adapter.settings.validate({ minutes: 20 }).rule).toBe('standard');
    });

    it('記録は重ね方ごとに分ける', () => {
        const stats = emptyStats();
        recordGame(stats, { won: true, moves: 200, ms: 1000, rule: 'streets' });
        expect(stats.free.played).toBe(0);
        expect(normalizeStats(JSON.parse(JSON.stringify(stats))).streets.bestMoves).toBe(200);
    });
});
