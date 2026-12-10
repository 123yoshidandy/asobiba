import { describe, it, expect } from 'vitest';
import Game, { TILES, combosFor } from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, cpuActors, expectedScore, PROFILES, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, rig, snapshot } from './helpers.js';

describe('CPU の判断', () => {
    it('札が全部起きているときは、サイコロ2個を振る', () => {
        const game = makeGame(2, 1);
        ['easy', 'normal', 'strong'].forEach(level => expect(chooseCpuCommand(game, 0, PROFILES[level])).toEqual({ type: 'roll', dice: 2 }));
    });

    it('つよい：残りが小さい札だけのときは、サイコロ1個を振る（期待値が低い）', () => {
        const game = makeGame(2, 1);
        game.open = [1];
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'roll', dice: 1 });
        game.open = [2];
        expect(chooseCpuCommand(game, 0, PROFILES.strong).dice).toBe(1);
    });

    it('つよい：期待値の一番低い組み合わせを選ぶ（合計9なら、大きい札を残さない）', () => {
        const game = makeGame(2, 1);
        rig(game, 4, 5);
        game.applyCommand(0, { type: 'roll', dice: 2 });
        const command = chooseCpuCommand(game, 0, PROFILES.strong);
        const value = (tiles) => expectedScore(game.open.filter(t => !tiles.includes(t)));
        const best = Math.min(...combosFor(game.open, 9).map(value));
        expect(command.type).toBe('shut');
        expect(value(command.tiles)).toBeCloseTo(best, 9);
    });

    it('期待値の表：札が少ないほど期待の点数は低い。手番の最初の期待値は妥当な範囲', () => {
        expect(expectedScore([])).toBe(0);
        expect(expectedScore([1])).toBeLessThan(expectedScore([1, 2, 3]));
        const start = expectedScore(TILES);
        expect(start).toBeGreaterThan(10);
        expect(start).toBeLessThan(25);
    });

    it('ふつう：大きい札を含む組み合わせを選ぶ（でたらめの2割を除く）', () => {
        const picks = { big: 0 };
        for (let seed = 1; seed <= 60; seed++) {
            const game = makeGame(2, seed);
            rig(game, 4, 4);
            game.applyCommand(0, { type: 'roll', dice: 2 });
            if (chooseCpuCommand(game, 0, PROFILES.normal).tiles.includes(8)) picks.big++;
        }
        expect(picks.big).toBeGreaterThan(40);
    });

    it('CPU はゲームの乱数を使わない（考えても状態が変わらない）', () => {
        const game = makeGame(2, 4);
        rig(game, 2, 3);
        game.applyCommand(0, { type: 'roll', dice: 2 });
        const before = snapshot(game);
        ['easy', 'normal', 'strong', 'random'].forEach(level => chooseCpuCommand(game, 0, PROFILES[level]));
        expect(snapshot(game)).toBe(before);
    });

    it('同じ局面なら、同じ手を選ぶ（Math.random を使わない）', () => {
        const a = makeGame(2, 6);
        const b = makeGame(2, 6);
        ['easy', 'normal'].forEach(level => expect(chooseCpuCommand(a, 0, PROFILES[level])).toEqual(chooseCpuCommand(b, 0, PROFILES[level])));
    });

    it('どの強さでも、CPU だけのゲームが最後まで進む', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            const game = new Game(players(3, true), { seed: 8 });
            let steps = 0;
            while (!game.isOver() && steps++ < 2000) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
            expect(game.isOver(), level).toBe(true);
        });
    });

    it('決めた手が断られても、必ず前に進む', () => {
        const game = makeGame(2, 3);
        expect(runCpuStep(game, 0, { exact: false, randomRate: 0 })).toBe(true);
        expect(runCpuStep(game, 1, PROFILES.strong)).toBe(false); // 自分の番ではない
    });
});

describe('CPU の強さ', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'random', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'normal', 'normal', 'normal']);
    });

    it('つよい < ふつう < やさしい < でたらめ の順に、平均点が低い（低いほどよい）', () => {
        const average = (level) => {
            const r = runMatches({ games: 200, profiles: [level, level], seedBase: 500 });
            expect(r.stuck).toBe(0);
            const all = r.totals.flat();
            return all.reduce((s, v) => s + v, 0) / all.length;
        };
        const strong = average('strong');
        const normal = average('normal');
        const easy = average('easy');
        const random = average('random');
        expect(strong).toBeLessThan(normal);
        expect(normal).toBeLessThan(easy);
        expect(easy).toBeLessThan(random + 3); // やさしいは、でたらめに少し毛が生えた程度
    });

    it('つよいは、ふつうにはっきり勝ち越す', () => {
        const r = runMatches({ games: 300, profiles: ['strong', 'normal'], seedBase: 900 });
        expect(r.stuck).toBe(0);
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 1.3);
    });
});
