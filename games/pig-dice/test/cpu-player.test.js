import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide, runCpuStep, cpuActors, solve, chances, firstPlayerWinRate, holdLine, PROFILES, LEVELS, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot } from './helpers.js';
import { createRandom } from '../public/js/random.js';
import { createHash } from 'node:crypto';

const state = (turnPoints, extra = {}) => ({ phase: 'play', variant: 'classic', target: 100, turnPoints, score: 0, best: 0, ...extra });
const fixed = () => 0.5;

describe('勝つ確率の表（つよい）', () => {
    it('ピッグ100点：先手の勝つ確率は、最善どうしで 53.06%（文献の値）', () => {
        expect(firstPlayerWinRate('classic', 100)).toBeCloseTo(0.5306, 3);
    });

    it('同じ引数なら、表を使い回す', () => {
        expect(solve('intro', 50)).toBe(solve('intro', 50));
    });

    it('止めるか振るかの境目：点が 0 から振り、20点あたりで止める。ふつうの止める点は 20', () => {
        const sol = solve('classic', 100);
        expect(chances(sol, 0, 0, 0).hold).toBeLessThan(0);
        const line = (() => { for (let k = 1; k < 60; k++) { const c = chances(sol, 0, 0, k); if (c.hold >= c.roll) return k; } return null; })();
        expect(line).toBeGreaterThanOrEqual(19);
        expect(line).toBeLessThanOrEqual(23);
        expect(holdLine('classic')).toBe(20);
        expect(holdLine('big')).toBeGreaterThan(holdLine('classic'));
    });

    it('点差で変わる：相手が目標の寸前なら欲張り、自分が圧倒的に勝っていれば早く止める', () => {
        const sol = solve('classic', 100);
        const hold = (i, j, k) => { const c = chances(sol, i, j, k); return c.hold >= c.roll; };
        expect(hold(0, 0, 25)).toBe(true);
        expect(hold(0, 95, 25)).toBe(false);   // 相手が 95 点：25点では足りない
        expect(hold(70, 10, 17)).toBe(true);    // 大きくリードしていれば、堅く止める
        expect(hold(0, 0, 100)).toBe(true);     // 目標に届く点は止めて勝つ
    });

    it('止めて目標に届くときは、止める（勝ちの確率 1）。振るより必ず大きい', () => {
        const sol = solve('intro', 50);
        const c = chances(sol, 25, 0, 25);
        expect(c.hold).toBe(1);
        expect(c.roll).toBeLessThan(1);
        expect(decide(state(25, { variant: 'intro', target: 50, score: 25 }), fixed, PROFILES.strong)).toEqual({ type: 'hold' });
    });

    it('ビッグピッグ・入門の表も作れる（確率の値が 0〜1）', () => {
        ['intro', 'big'].forEach(id => {
            const p = firstPlayerWinRate(id, id === 'intro' ? 50 : 100);
            expect(p).toBeGreaterThan(0.4);
            expect(p).toBeLessThan(0.6);
        });
    });
});

describe('CPU の判断', () => {
    it('点がなければ、どの強さでも振る', () => {
        Object.values(PROFILES).forEach(profile => {
            expect(decide(state(0), fixed, profile)).toEqual({ type: 'roll' });
        });
    });

    it('ふつうは、止める点の目安（20点）の6割＝12点で止める。目標に届くなら止める', () => {
        expect(decide(state(11), fixed, PROFILES.normal)).toEqual({ type: 'roll' });
        expect(decide(state(12), fixed, PROFILES.normal)).toEqual({ type: 'hold' });
        expect(decide(state(8, { score: 92 }), fixed, PROFILES.normal)).toEqual({ type: 'hold' });
        expect(decide(state(8, { score: 92 }), fixed, PROFILES.strong)).toEqual({ type: 'hold' });
    });

    it('つよいは、いくつで止めるかを点差で変える', () => {
        expect(decide(state(25, { score: 0, best: 95 }), fixed, PROFILES.strong)).toEqual({ type: 'roll' });
        expect(decide(state(25, { score: 0, best: 0 }), fixed, PROFILES.strong)).toEqual({ type: 'hold' });
    });

    it('やさしいは、ほとんど無作為（乱数が小さいとき無作為、大きいときだけふつうと同じ）', () => {
        // randomRate 0.85：乱数 0.9 なら「ふつう」の判断
        expect(decide(state(25), () => 0.9, PROFILES.easy)).toEqual({ type: 'hold' });
        expect(decide(state(5), () => 0.9, PROFILES.easy)).toEqual({ type: 'roll' });
        // 乱数 0.1 なら無作為（holdRate 0.4 より小さい乱数 → 止める）
        expect(decide(state(2), () => 0.1, PROFILES.easy)).toEqual({ type: 'hold' });
        expect(decide(state(2), () => 0.5, PROFILES.easy).type).toBe('roll');
    });

    it('どの強さでも、選ぶ手は必ず通る', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            ['intro', 'classic', 'big'].forEach(variant => {
                const game = new Game(players(3, true), { seed: 11, variant });
                let steps = 0;
                while (!game.isOver() && steps++ < 20000) {
                    expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level]), level).toBe(true);
                }
                expect(game.isOver(), `${level} ${variant}`).toBe(true);
            });
        });
    });

    it('CPU はゲームの乱数を使わない（考えても状態が変わらない）', () => {
        const game = new Game(players(2, true), { seed: 4 });
        game.applyCommand(0, { type: 'roll' });
        const before = snapshot(game);
        decide(state(5), createRandom(1), PROFILES.easy);
        expect(snapshot(game)).toBe(before);
    });

    it('乱数を渡して同じなら、同じ手を選ぶ（Math.random を使わない）', () => {
        [PROFILES.easy, PROFILES.normal, PROFILES.strong].forEach(profile => {
            expect(decide(state(15), createRandom(5), profile)).toEqual(decide(state(15), createRandom(5), profile));
        });
    });
});

describe('CPU の強さ', () => {
    it('強さの名前は3つで、旧い名前を読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'practice', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'easy', 'normal', 'normal']);
    });

    it('つよい > ふつう > やさしい の順に強い（決まったシードの小さな対戦。入門の50点）', () => {
        const strongVsNormal = runMatches({ games: 400, profiles: ['strong', 'normal'], seedBase: 900, variant: 'intro' });
        const normalVsEasy = runMatches({ games: 200, profiles: ['normal', 'easy'], seedBase: 900, variant: 'intro' });
        expect(strongVsNormal.stuck).toBe(0);
        expect(normalVsEasy.stuck).toBe(0);
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1] * 1.3); // 目安は 63% 対 37%
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1] * 2);
    });

    it('ピッグ（100点）でも、つよいがふつうに勝ち越す', () => {
        const r = runMatches({ games: 300, profiles: ['strong', 'normal'], seedBase: 500, variant: 'classic' });
        expect(r.stuck).toBe(0);
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 1.3);
    });
});

describe('勝つ確率の表の固定', () => {
    it('表の値が1ビットも変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        for (const variant of ['intro', 'classic', 'big']) hash.update(new Uint8Array(solve(variant, 50).P.buffer));
        expect(hash.digest('hex')).toBe('73395f9e288bb4aebbcee5050881fb898cdb45d1');
    });
});
