import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, totalOf, keyOf, validPath, wordOf } from '../public/js/game.js';
import { solve, getDictionary, makePuzzle } from '../public/js/puzzle.js';
import { normalizeWord } from '../public/js/kana.js';

describe('盤づくり', () => {
    it('どの盤にも、十分な数の言葉が入る', () => {
        for (let seed = 1; seed <= 20; seed++) {
            expect(totalOf(createGame({ seed, size: 'small' }))).toBeGreaterThanOrEqual(25);
            expect(totalOf(createGame({ seed, size: 'normal' }))).toBeGreaterThanOrEqual(45);
        }
    });

    it('同じ種なら同じ盤。答えはどれも盤の上でつながる', () => {
        const a = createGame({ seed: 9 });
        expect(createGame({ seed: 9 }).cells).toEqual(a.cells);
        expect(makePuzzle(10, 'normal').cells).not.toEqual(a.cells);
        for (const [key, path] of Object.entries(a.answers)) {
            expect(validPath(a.n, path)).toBe(true);
            expect(keyOf(a, path)).toBe(key);
            expect(key.length).toBeGreaterThanOrEqual(3);
        }
    });

    it('濁点・小さい字は元の字でつなぐ', () => {
        expect(normalizeWord('がっこう')).toBe('かつこう');
        expect(getDictionary().words.get('いちこ')).toContain('いちご');
        expect(wordOf('いちこ')).toContain('いちご');
    });

    it('斜めを含む隣をたどって探す', () => {
        const cells = ['す', 'ぬ', 'ぬ', 'ぬ', 'い', 'ぬ', 'か', 'ぬ', 'ぬ'];
        expect(solve(cells, 3)['すいか']).toEqual([0, 4, 6]);
    });
});

describe('遊ぶ', () => {
    it('一覧の言葉だけを1回ずつ数える。断るときは状態を変えない', () => {
        const game = createGame({ seed: 3 });
        const [key, path] = Object.entries(game.answers)[0];
        expect(applyCommand(game, { type: 'find', path }).ok).toBe(true);
        expect(game.found).toEqual([key]);
        const before = JSON.stringify(game);
        for (const command of [{ type: 'find', path }, { type: 'find', path: path.slice(0, 2) }, { type: 'find', path: [0, 24, 1] }, { type: 'find', path: [0, 1, 0] }, null]) {
            expect(applyCommand(game, command).ok).toBe(false);
        }
        expect(JSON.stringify(game)).toBe(before);
        expect(applyCommand(game, { type: 'finish' }).ok).toBe(true);
        expect(applyCommand(game, { type: 'find', path }).ok).toBe(false);
    });

    it('全部見つけると終わる', () => {
        const game = createGame({ seed: 4, size: 'small' });
        for (const path of Object.values(game.answers)) expect(applyCommand(game, { type: 'find', path }).ok).toBe(true);
        expect(game.done).toBe(true);
    });
});

describe('記録からの再現', () => {
    it('同じ種と記録から、同じ状態になる', () => {
        const game = createGame({ seed: 12 });
        for (const path of Object.values(game.answers).slice(0, 5)) applyCommand(game, { type: 'find', path });
        applyCommand(game, { type: 'finish' });
        expect(replay({ seed: 12, size: 'normal', log: game.log })).toEqual(game);
        expect(() => replay({ seed: 12, size: 'normal', log: ['0.0.0'] })).toThrow();
    });
});
