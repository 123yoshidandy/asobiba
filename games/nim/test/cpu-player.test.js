import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide, runCpuStep, cpuActors, bestMove, PROFILES, LEVELS, normalizeLevel, stateOf } from '../public/js/cpu-player.js';
import { winningMoves, nimSum, applyMove, legalMoves } from '../public/js/nim-math.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot } from './helpers.js';
import { createRandom } from '../public/js/random.js';

const state = (piles, extra = {}) => ({ piles, misere: false, limit: 0, ...extra });
const fixed = () => 0.5;

describe('CPU の判断', () => {
    it('つよいは、必ず勝てる手を打つ（ふつうのニム：ニム和を 0 にする）', () => {
        expect(decide(state([3, 4, 5]), fixed, PROFILES.strong)).toEqual({ type: 'take', pile: 0, count: 2 });
        for (const piles of [[1, 2, 3, 4], [6, 2, 9], [7, 7, 1], [5, 5, 5, 5, 1]]) {
            const move = decide(state(piles), createRandom(3), PROFILES.strong);
            const after = applyMove(piles, move);
            expect(nimSum(after), piles.join()).toBe(0);
        }
    });

    it('つよいは、ミゼアでも正しく打つ（終盤は 1個の山の数を奇数にする）', () => {
        expect(decide(state([1, 1, 3], { misere: true }), fixed, PROFILES.strong)).toEqual({ type: 'take', pile: 2, count: 2 });
        expect(decide(state([1, 3], { misere: true }), fixed, PROFILES.strong)).toEqual({ type: 'take', pile: 1, count: 3 });
    });

    it('つよいは、上限があっても正しく打つ（上限を超えず、相手を負け局面にする）', () => {
        const piles = [5, 6, 6];
        const move = decide(state(piles, { limit: 3 }), fixed, PROFILES.strong);
        expect(move.count).toBeLessThanOrEqual(3);
        expect(winningMoves(piles, { limit: 3 })).toContainEqual({ pile: move.pile, count: move.count });
    });

    it('負けの局面では、いちばん大きい山から1個取る', () => {
        expect(decide(state([1, 3, 5, 7]), fixed, PROFILES.strong)).toEqual({ type: 'take', pile: 3, count: 1 });
        expect(bestMove(state([2, 2]), fixed)).toEqual({ pile: 0, count: 1 });
    });

    it('ふつうは 25%、やさしいは 85% が無作為。乱数が小さいときは無作為、大きいときだけ最善', () => {
        const piles = [3, 4, 5];
        const best = { type: 'take', pile: 0, count: 2 };
        expect(decide(state(piles), () => 0.9, PROFILES.normal)).toEqual(best);
        expect(decide(state(piles), () => 0.9, PROFILES.easy)).toEqual(best);
        expect(decide(state(piles), () => 0.2, PROFILES.easy)).not.toEqual(best);
        // 乱数 0.2：ふつう（25%）は無作為、やさしい（85%）も無作為。0.5 なら、ふつうは最善・やさしいは無作為
        expect(decide(state(piles), () => 0.5, PROFILES.normal)).toEqual(best);
        expect(decide(state(piles), () => 0.5, PROFILES.easy)).not.toEqual(best);
    });

    it('どの強さでも、選ぶ手は必ず通る（設定をまたいで）', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            [{}, { piles: 5 }, { rule: 'misere' }, { limit: 2 }, { rule: 'misere', limit: 3, layout: 'random', piles: 4 }].forEach((options, i) => {
                const game = new Game(players(2, true), { seed: 11 + i, ...options });
                let steps = 0;
                while (!game.isOver() && steps++ < 1000) {
                    expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level]), level).toBe(true);
                }
                expect(game.isOver(), `${level} ${JSON.stringify(options)}`).toBe(true);
            });
        });
    });

    it('CPU はゲームの乱数を使わない（考えても状態が変わらない）', () => {
        const game = new Game(players(2, true), { seed: 4 });
        const before = snapshot(game);
        decide(stateOf(game), createRandom(1), PROFILES.easy);
        expect(snapshot(game)).toBe(before);
    });

    it('乱数を渡して同じなら、同じ手を選ぶ（Math.random を使わない）', () => {
        [PROFILES.easy, PROFILES.normal, PROFILES.strong].forEach(profile => {
            expect(decide(state([3, 4, 5]), createRandom(5), profile)).toEqual(decide(state([3, 4, 5]), createRandom(5), profile));
        });
    });

    it('選ぶ手は合法手のどれか', () => {
        const piles = [2, 0, 6];
        for (let seed = 1; seed < 40; seed++) {
            const move = decide(state(piles, { limit: 3 }), createRandom(seed), PROFILES.random);
            expect(legalMoves(piles, 3)).toContainEqual({ pile: move.pile, count: move.count });
        }
    });
});

describe('CPU の強さ', () => {
    it('強さの名前は3つで、旧い名前を読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'practice', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'easy', 'normal', 'normal']);
    });

    it('つよい > ふつう > やさしい の順に強い（決まったシードの小さな対戦。3・4・5）', () => {
        const strongVsNormal = runMatches({ games: 200, profiles: ['strong', 'normal'], seedBase: 900 });
        const normalVsEasy = runMatches({ games: 200, profiles: ['normal', 'easy'], seedBase: 900 });
        expect(strongVsNormal.stuck).toBe(0);
        expect(normalVsEasy.stuck).toBe(0);
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1] * 1.5);
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1] * 1.5);
    });

    it('ミゼア・上限つき・ランダム配置でも、つよいがふつうに勝ち越す', () => {
        [{ rule: 'misere' }, { limit: 3 }, { layout: 'random', piles: 4 }].forEach(options => {
            const r = runMatches({ games: 120, profiles: ['strong', 'normal'], seedBase: 300, options });
            expect(r.stuck).toBe(0);
            expect(r.wins[0], JSON.stringify(options)).toBeGreaterThan(r.wins[1]);
        });
    });
});
