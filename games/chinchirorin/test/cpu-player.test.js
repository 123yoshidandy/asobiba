import { describe, it, expect } from 'vitest';
import Game, { judge, NONE_HAND, betChoices, MAX_ROLLS } from '../public/js/game.js';
import { decide, runCpuStep, cpuActors, childValue, parentValue, parentStay, childValueWithDouble, PROFILES, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot, makeGame, betAll, rig } from './helpers.js';
import { createRandom } from '../public/js/random.js';

const fixed = () => 0.5;
const base = { phase: 'bet', parent: false, points: 1000, bestOther: 1000, lastRound: false, canDouble: true, current: null, parentHand: null, left: 2 };

describe('期待値（つよい）', () => {
    it('親の出目が小さいほど、子の期待値は高い。大きな出目には負ける', () => {
        const values = [1, 2, 3, 4, 5, 6].map(e => childValue(judge([e === 6 ? 5 : 6, e === 6 ? 5 : 6, e]), MAX_ROLLS));
        for (let i = 0; i < values.length - 1; i++) expect(values[i]).toBeGreaterThan(values[i + 1]);
        expect(values[0]).toBeGreaterThan(0);
        expect(values[5]).toBeLessThan(0);
        expect(childValue(NONE_HAND, MAX_ROLLS)).toBeGreaterThan(0.5);
    });

    it('振れる回数が多いほど、子の期待値は高い', () => {
        const parent = judge([3, 3, 4]);
        expect(childValue(parent, 3)).toBeGreaterThan(childValue(parent, 2));
        expect(childValue(parent, 2)).toBeGreaterThan(childValue(parent, 1));
    });

    it('親は、ヒフミを避けて、シゴロ以上の役を好む。倍賭けがあるぶん、子の見返りは増える', () => {
        expect(parentStay(judge([1, 1, 1]))).toBe(5);
        expect(parentStay(judge([4, 5, 6]))).toBe(2);
        expect(parentStay(judge([1, 2, 3]))).toBe(-2);
        const hand = judge([2, 2, 1]);
        expect(childValueWithDouble(hand)).toBeGreaterThan(childValue(hand, MAX_ROLLS));
        expect(parentValue(3)).toBeLessThan(0.2); // 親が有利になりすぎない
        expect(parentValue(3)).toBeGreaterThan(-1);
    });
});

describe('CPU の判断', () => {
    it('振る前は振り、精算のあとは「次へ」', () => {
        expect(decide({ ...base, phase: 'roll' }, fixed, PROFILES.strong)).toEqual({ type: 'roll' });
        expect(decide({ ...base, phase: 'settled' }, fixed, PROFILES.easy)).toEqual({ type: 'next' });
    });

    it('つよい：親の出目が小さいときだけ倍賭けする（期待値が正のとき）', () => {
        const double = (hand) => decide({ ...base, phase: 'double', parentHand: hand }, fixed, PROFILES.strong).yes;
        expect(double(judge([2, 2, 1]))).toBe(true);
        expect(double(NONE_HAND)).toBe(true);
        expect(double(judge([2, 2, 6]))).toBe(false);
        expect(decide({ ...base, phase: 'double', canDouble: false, parentHand: NONE_HAND }, fixed, PROFILES.strong).yes).toBe(false);
    });

    it('ふつう：親が目なしか1の目のときだけ倍賭けする', () => {
        const double = (hand) => decide({ ...base, phase: 'double', parentHand: hand }, fixed, PROFILES.normal).yes;
        expect(double(NONE_HAND)).toBe(true);
        expect(double(judge([2, 2, 1]))).toBe(true);
        expect(double(judge([2, 2, 3]))).toBe(false);
    });

    it('つよい：子は親の出目に負けそうなら振り直し、勝てそうならそのままにする', () => {
        const state = (parentEye, myEye, left = 2) => ({ ...base, phase: 'choice', parentHand: judge([6, 6, parentEye]), current: judge([3, 3, myEye]), left });
        expect(decide(state(5, 2), fixed, PROFILES.strong).type).toBe('roll');
        expect(decide(state(2, 6), fixed, PROFILES.strong).type).toBe('stay');
        // 回数がもう残っていなければ、振り直しの見込みがないので、同じ出目のままの方がいい（負けるよりは引き分けを狙う）
        expect(decide(state(5, 5, 1), fixed, PROFILES.strong).type).toBe('stay');
    });

    it('つよい：親は、出目が小さいときに振り直し、大きいときはそのままにする', () => {
        const state = (eye, left = 2) => ({ ...base, phase: 'choice', parent: true, current: judge([3, 3, eye]), left });
        expect(decide(state(1), fixed, PROFILES.strong).type).toBe('roll');
        expect(decide(state(6), fixed, PROFILES.strong).type).toBe('stay');
    });

    it('賭け点は、選べる額のどれか。つよいは、3倍に負けても脱落しない額まで', () => {
        [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random].forEach(profile => {
            for (const points of [1000, 340, 70, 10]) {
                const { amount } = decide({ ...base, points }, createRandom(points), profile);
                expect(betChoices(points)).toContain(amount);
            }
        });
        expect(decide({ ...base, points: 1000 }, fixed, PROFILES.strong).amount).toBe(100);
        expect(decide({ ...base, points: 300 }, fixed, PROFILES.strong).amount).toBe(50);
        expect(decide({ ...base, points: 20 }, fixed, PROFILES.strong).amount).toBe(10);
        // 最後の回に大きくリードしているなら、最小に守る
        expect(decide({ ...base, points: 3000, bestOther: 1000, lastRound: true }, fixed, PROFILES.strong).amount).toBe(10);
    });

    it('どの強さでも、選ぶ手は必ず通る', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (const n of [2, 3, 5]) {
                const game = new Game(players(n, true), { seed: 11 + n, rounds: 8 });
                let steps = 0;
                while (!game.isOver() && steps++ < 20000) {
                    expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level]), `${level}/${n}: ${game.lastError}`).toBe(true);
                }
                expect(game.isOver(), level).toBe(true);
            }
        });
    });

    it('CPU はゲームの乱数を使わない（考えても状態が変わらない）', () => {
        const game = new Game(players(2, true), { seed: 4 });
        game.applyCommand(1, { type: 'bet', amount: 50 });
        const before = snapshot(game);
        decide({ ...base, phase: 'roll' }, createRandom(1), PROFILES.easy);
        decide({ ...base, phase: 'bet' }, createRandom(1), PROFILES.easy);
        expect(snapshot(game)).toBe(before);
    });

    it('乱数を渡して同じなら、同じ手を選ぶ（Math.random を使わない）', () => {
        [PROFILES.easy, PROFILES.normal, PROFILES.strong].forEach(profile => {
            expect(decide(base, createRandom(5), profile)).toEqual(decide(base, createRandom(5), profile));
        });
    });
});

describe('CPU の強さ', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'practice', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'easy', 'normal', 'normal']);
    });

    it('つよい > ふつう > やさしい の順に強い（決まったシードの小さな対戦）', () => {
        const strongVsNormal = runMatches({ games: 2000, profiles: ['strong', 'normal'], seedBase: 900 });
        const normalVsEasy = runMatches({ games: 1000, profiles: ['normal', 'easy'], seedBase: 900 });
        expect(strongVsNormal.stuck).toBe(0);
        expect(normalVsEasy.stuck).toBe(0);
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1] * 1.15);
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1]);
    });

    it('払いの合計は保たれ、勝敗は人数に関係なく最後まで決まる（3人・5人の対戦で止まらない）', () => {
        const three = runMatches({ games: 60, profiles: ['strong', 'normal', 'easy'], seedBase: 5 });
        const five = runMatches({ games: 40, profiles: ['strong', 'normal', 'easy', 'random', 'normal'], seedBase: 5 });
        expect(three.stuck + five.stuck).toBe(0);
        expect(three.finished).toBe(60);
        expect(five.finished).toBe(40);
    });
});

describe('ゲームの流れの中での CPU', () => {
    it('親の CPU が出目で振り直す・そのままにするを選び、子の CPU が倍賭けを選ぶ', () => {
        const game = makeGame(3);
        game.players.forEach(p => { p.isCPU = true; });
        betAll(game);
        rig(game, [[6, 6, 1]]);
        runCpuStep(game, 0, PROFILES.strong); // 親が6・6・1（1の目）を振る
        expect(game.phase).toBe('choice');
        runCpuStep(game, 0, PROFILES.strong);
        expect(game.last.attempt).toBe(2); // 1の目は弱いので、振り直した
    });
});
