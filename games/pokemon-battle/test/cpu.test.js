import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { normalizeLevel, LEVELS, chooseCommand } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';

describe('CPU の強さ', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'normal', 'normal']);
        // 旧い保存（level: 'hard'）の対戦でも、つよいで打てる
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 3, level: 'hard' });
        for (let i = 0; i < 4; i++) expect(game.applyCommand(game.actors()[0], chooseCommand(game, game.actors()[0]))).toBe(true);
    });

    it('やさしい < ふつう < つよい（シード付きの勝ち越しで比べる。止まる試合はない）', () => {
        const a = runMatches({ a: 'normal', b: 'easy', games: 16, seedBase: 100 });
        const b = runMatches({ a: 'strong', b: 'normal', games: 16, seedBase: 200 });
        expect(a.stuck + b.stuck).toBe(0);
        expect(a.wins).toBeGreaterThan(a.losses * 2);
        expect(b.wins).toBeGreaterThan(b.losses);
    });

    it('版2でも、つよいはふつうに6割以上勝ち、平均ターンが短すぎない', () => {
        const r = runMatches({ a: 'strong', b: 'normal', games: 20, seedBase: 300, rules: 2 });
        const even = runMatches({ a: 'strong', b: 'strong', games: 20, seedBase: 400, rules: 2 });
        expect(r.stuck + even.stuck).toBe(0);
        expect(r.wins).toBeGreaterThanOrEqual(12);
        expect(even.rounds / 20).toBeGreaterThan(5);
        expect(even.rounds / 20).toBeLessThan(11);
    });
});
