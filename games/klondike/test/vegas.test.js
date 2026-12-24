import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, undo, canDraw, canUndo, vegasScore } from '../public/js/game.js';
import adapter from '../public/js/race-adapter.js';
import { normalizeStats, recordVegas, emptyStats } from '../public/js/stats.js';

const drawAll = (game) => {
    let steps = 0;
    while (canDraw(game) && steps++ < 200) applyCommand(game, { type: 'draw' });
    return steps;
};

describe('ベガス', () => {
    it('山札は1枚めくりで1周、3枚めくりで3周まで', () => {
        const one = createGame({ seed: 1, vegas: true });
        expect(drawAll(one)).toBe(24);
        expect(one.stock).toHaveLength(0);
        expect(applyCommand(one, { type: 'draw' }).ok).toBe(false);
        const three = createGame({ seed: 1, draw: 3, vegas: true });
        expect(drawAll(three)).toBe(8 * 3 + 2);
    });

    it('点は組札の枚数×5−52。めくった手は戻せない', () => {
        const game = createGame({ seed: 1, vegas: true });
        expect(vegasScore(game)).toBe(-52);
        applyCommand(game, { type: 'draw' });
        expect(canUndo(game)).toBe(false);
        expect(undo(game)).toBeNull();
        expect(replay(game)).toEqual(game);
    });

    it('今までの遊び方の局面には、印を足さない', () => {
        const game = createGame({ seed: 1 });
        expect(game.vegas).toBeUndefined();
        applyCommand(game, { type: 'draw' });
        expect(canUndo(game)).toBe(true);
    });

    it('記録は点の累計を足して、保存を読み直しても残る', () => {
        const stats = emptyStats();
        recordVegas(stats, 1, { won: false, score: -32 });
        recordVegas(stats, 1, { won: true, score: 208, moves: 100, ms: 1000 });
        expect(normalizeStats(JSON.parse(JSON.stringify(stats))).free.vegas1).toEqual({ played: 2, won: 1, bestMoves: 100, bestMs: 1000, points: 176 });
    });

    it('部屋の CPU は最後まで進み、記録から同じ局面になる', () => {
        for (const draw of [1, 3]) {
            const settings = adapter.settings.validate({ draw, minutes: 5, vegas: true });
            const game = adapter.create({ seed: 3, settings });
            let steps = 0;
            while (adapter.cpu.step(game, { level: 'strong', random: () => 0.9 }) !== false && steps < 2000) steps++;
            expect(steps).toBeLessThan(2000);
            expect(adapter.replay({ seed: 3, settings, log: adapter.logOf(game) }).foundations).toEqual(game.foundations);
            expect(adapter.measure(game).points).toBe(vegasScore(game));
        }
    });
});
