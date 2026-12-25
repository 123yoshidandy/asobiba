import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, undo, setsOf, moveError, dealError, rankOf, suitOf } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { suggest } from '../public/js/hint.js';
import { SCORPION_DEALS } from '../public/js/scorpion-deals.js';
import adapter from '../public/js/race-adapter.js';
import { normalizeStats, recordGame } from '../public/js/stats.js';

const card = (suit, rank) => suit * 13 + rank;
const board = (tableau, stock = []) => ({
    seed: 0, suits: 4, scorpion: true, stock, sets: [], commands: [], won: false,
    tableau: Array.from({ length: 7 }, (_, i) => ({ down: [], up: tableau[i] ?? [] }))
});

describe('スコーピオン', () => {
    it('52枚を7列に7枚ずつ配る。左の4列は下の3枚が伏せ札で、残りは3枚', () => {
        const game = createGame({ seed: 1, scorpion: true });
        expect(game.tableau.map(p => p.down.length)).toEqual([3, 3, 3, 3, 0, 0, 0]);
        expect(game.tableau.map(p => p.down.length + p.up.length)).toEqual([7, 7, 7, 7, 7, 7, 7]);
        expect(game.stock).toHaveLength(3);
        expect(game.suits).toBe(4);
        expect(setsOf(game)).toBe(4);
        expect(createGame({ seed: 1 }).scorpion).toBeUndefined();
        applyCommand(game, { type: 'deal' });
        expect(game.stock).toHaveLength(0);
        expect(game.tableau.slice(0, 3).map(p => p.down.length + p.up.length)).toEqual([8, 8, 8]);
        expect(replay(game)).toEqual(game);
        expect(undo(game).stock).toHaveLength(3);
    });

    it('表の札は上の札ごと同じマークの1つ大きい札へ。空いた列には K だけ', () => {
        const game = board([[card(1, 6), card(0, 11), card(1, 2)], [card(1, 7)], [card(0, 7)]], [card(2, 0)]);
        expect(moveError(game, { from: 0, to: 1, count: 3 })).toBe(null);
        expect(moveError(game, { from: 0, to: 2, count: 3 })).toBeTruthy();
        expect(moveError(game, { from: 0, to: 3, count: 3 })).toBeTruthy();
        expect(moveError(game, { from: 0, to: 3, count: 2 })).toBeTruthy();
        const king = board([[card(0, 0), card(3, 12), card(1, 2)]]);
        expect(moveError(king, { from: 0, to: 3, count: 2 })).toBe(null);
        // 空いた列があっても配れる
        expect(dealError(game)).toBe(null);
    });

    it('同じマークの K から A がそろうと取り除く', () => {
        const run = Array.from({ length: 13 }, (_, i) => card(2, 12 - i));
        const game = board([run.slice(0, 12), [run[12]]]);
        game.sets = [[], [], []];
        const result = applyCommand(game, { type: 'move', from: 1, to: 0, count: 1 });
        expect(result.ok).toBe(true);
        expect(game.won).toBe(true);
        expect(rankOf(game.sets[3][0])).toBe(12);
        expect(suitOf(game.sets[3][0], 4)).toBe(2);
    });

    it('上の札をどけた列に、そろった組が出たら取り除く', () => {
        const run = Array.from({ length: 13 }, (_, i) => card(2, 12 - i));
        const game = board([[...run, card(0, 4)], [card(0, 5)]]);
        expect(applyCommand(game, { type: 'move', from: 0, to: 1, count: 1 }).ok).toBe(true);
        expect(game.sets).toHaveLength(1);
        expect(game.tableau[0].up).toEqual([]);
    });

    it('同梱の番号は重ならず、ソルバーで上がれる（先頭の10個）。ヒントも手順を出す', () => {
        expect(new Set(SCORPION_DEALS).size).toBe(SCORPION_DEALS.length);
        expect(SCORPION_DEALS.length).toBeGreaterThanOrEqual(400);
        for (const seed of SCORPION_DEALS.slice(0, 10)) {
            const game = createGame({ seed, scorpion: true });
            const result = solve(game, { maxNodes: 30000 });
            expect(result.status).toBe('solved');
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
        }
        expect(suggest(createGame({ seed: SCORPION_DEALS[0], scorpion: true })).kind).toBe('solver');
    });

    it('オンラインは部屋の種類で配り、記録から再現できる', () => {
        const settings = adapter.settings.validate({ rule: 'scorpion', suits: 1, minutes: 10 });
        const game = adapter.create({ seed: 3, settings });
        expect(game.scorpion).toBe(true);
        expect(SCORPION_DEALS).toContain(game.seed);
        expect(adapter.measure(game)).toMatchObject({ score: 0, sets: 0, total: 4 });
        for (let i = 0; i < 400 && adapter.cpu.step(game, { level: 'strong', random: () => 0.5 }); i++);
        expect(adapter.replay({ seed: 3, settings, log: adapter.logOf(game) }).tableau).toEqual(game.tableau);
        // rule がない古い部屋は、スパイダー
        expect(adapter.create({ seed: 3, settings: { suits: 1, minutes: 10 } }).scorpion).toBeUndefined();
    });

    it('記録はスパイダーと分ける', () => {
        const stats = normalizeStats(null);
        recordGame(stats, 4, { won: true, moves: 60, ms: 1000, score: 800, scorpion: true });
        expect(normalizeStats(stats).free.scorpion.won).toBe(1);
        expect(stats.free[4].played).toBe(0);
    });
});
