import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide, runCpuStep, cpuActors, expectedValue, bankLine, PROFILES, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot } from './helpers.js';
import { createRandom } from '../public/js/random.js';

const state = (dice, turnPoints = 0, extra = {}) => ({ phase: 'choose', dice, turnPoints, score: 0, best: 0, last: false, target: 10000, ...extra });
const fixed = () => 0.5;

describe('期待値（つよい）', () => {
    it('点が増えるほど、期待値は高い。多く振れるほど、期待値は高い', () => {
        expect(expectedValue(6, 0)).toBeGreaterThan(300);
        expect(expectedValue(6, 500)).toBeGreaterThan(expectedValue(6, 0) + 400);
        expect(expectedValue(6, 300)).toBeGreaterThan(expectedValue(2, 300));
        expect(expectedValue(1, 1000)).toBeLessThan(1000); // 1000点持っていて、1個だけ振るのは損
    });

    it('6個すべてを取れたら続ける', () => {
        const strong = PROFILES.strong;
        // 6個すべてを取れたら、続ける
        const hot = decide(state([1, 1, 1, 5, 5, 5], 0), fixed, strong);
        expect(hot).toEqual({ type: 'take', keep: [0, 1, 2, 3, 4, 5], bank: false });
    });

    it('1個取って残り3個、400点持っているなら止める', () => {
        const command = decide(state([1, 5, 2, 3, 4, 6], 250), fixed, PROFILES.strong);
        // 取り方は期待値で決まるので、種類だけ確かめる
        expect(command.type).toBe('take');
        const stop = decide(state([1, 2, 3, 4], 400), fixed, PROFILES.strong);
        expect(stop).toEqual({ type: 'take', keep: [0], bank: true });
    });

    it('目標に届くなら止める。最後の一巡では、相手を超えるなら止め、超えなければ続ける', () => {
        expect(decide(state([1, 2, 3, 4], 100, { score: 9800 }), fixed, PROFILES.strong).bank).toBe(true);
        expect(decide(state([1, 2, 3, 4], 100, { score: 9800 }), fixed, PROFILES.normal).bank).toBe(true);
        const behind = state([1, 2, 3, 4], 400, { last: true, score: 8000, best: 10300 });
        expect(decide(behind, fixed, PROFILES.strong).bank).toBe(false);
        expect(decide(behind, fixed, PROFILES.normal).bank).toBe(false);
        const ahead = state([1, 2, 3, 4], 400, { last: true, score: 10000, best: 10300 });
        expect(decide(ahead, fixed, PROFILES.strong).bank).toBe(true);
        expect(decide(ahead, fixed, PROFILES.normal).bank).toBe(true);
    });
});

describe('つよい（全員の点を見る）', () => {
    const table = (scores, extra = {}) => ({ seat: 0, scores, final: null, score: scores[0], best: Math.max(...scores.slice(1)), ...extra });

    it('目標に届いても、後ろの人に追い越されそうなら続ける。十分に離せば止める', () => {
        const close = state([1, 1, 1, 2, 3, 4], 0, table([9000, 9900, 9900, 9900]));
        expect(decide(close, fixed, PROFILES.strong).bank).toBe(false);
        const clear = state([1, 1, 1, 2, 3, 4], 2000, table([9800, 3000, 3000, 3000]));
        expect(decide(clear, fixed, PROFILES.strong).bank).toBe(true);
    });

    it('最後の番では、首位を超えたら止め、超えなければ続ける', () => {
        const last = { final: 1, last: true };
        const ahead = state([1, 2, 3, 4], 400, table([10000, 10300], last));
        expect(decide(ahead, fixed, PROFILES.strong).bank).toBe(true);
        const behind = state([1, 2, 3, 4], 400, table([8000, 10300], last));
        expect(decide(behind, fixed, PROFILES.strong).bank).toBe(false);
    });

    it('でたらめに打った途中の局面でも、必ず通る手を返す（目標が小さい対局も）', () => {
        for (const target of [10000, 300]) {
            const game = new Game(players(3, true), { seed: 6, target });
            for (let i = 0; i < 60 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                const copy = Game.replay(game.players, game.options, game.commands);
                expect(runCpuStep(copy, seat, PROFILES.strong)).toBe(true);
                expect(runCpuStep(game, seat, PROFILES.random)).toBe(true);
            }
        }
    });
});

describe('CPU の判断', () => {
    it('振る前は振り、ファークルのあとは「次へ」', () => {
        expect(decide({ phase: 'roll' }, fixed, PROFILES.strong)).toEqual({ type: 'roll' });
        expect(decide({ phase: 'farkle' }, fixed, PROFILES.easy)).toEqual({ type: 'next' });
    });

    it('ふつうは、得点になる目を全部取る。残りが多いうちは続け、少なくなって点がたまったら止める', () => {
        const all = decide(state([1, 1, 5, 2, 3, 6]), fixed, PROFILES.normal);
        expect(all.keep).toEqual([0, 1, 2]);
        expect(all.bank).toBe(false);
        expect(bankLine(6)).toBe(Infinity);
        expect(decide(state([1, 2, 3], 400), fixed, PROFILES.normal)).toEqual({ type: 'take', keep: [0], bank: true });
    });

    it('どの強さでも、選ぶ手は必ず通る（取る目は得点になる）', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            const game = new Game(players(2, true), { seed: 11 });
            let steps = 0;
            while (!game.isOver() && steps++ < 20000) {
                expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level]), level).toBe(true);
            }
            expect(game.isOver(), level).toBe(true);
        });
    });

    it('CPU はゲームの乱数を使わない（考えても状態が変わらない）', () => {
        const game = new Game(players(2, true), { seed: 4 });
        game.applyCommand(0, { type: 'roll' });
        const before = snapshot(game);
        decide({ phase: game.phase, dice: [...game.dice], turnPoints: 0, score: 0, best: 0, last: false, target: 10000 }, createRandom(1), PROFILES.easy);
        expect(snapshot(game)).toBe(before);
    });

    it('乱数を渡して同じなら、同じ手を選ぶ（Math.random を使わない）', () => {
        const s = state([1, 5, 2, 3, 3, 6]);
        [PROFILES.easy, PROFILES.normal, PROFILES.strong].forEach(profile => {
            expect(decide(s, createRandom(5), profile)).toEqual(decide(s, createRandom(5), profile));
        });
    });
});

describe('CPU の強さ', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'practice', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'easy', 'normal', 'normal']);
    });

    it('つよい > ふつう > やさしい の順に強い（決まったシードの小さな対戦）', () => {
        const strongVsNormal = runMatches({ games: 60, profiles: ['strong', 'normal'], seedBase: 900 });
        const normalVsEasy = runMatches({ games: 40, profiles: ['normal', 'easy'], seedBase: 900 });
        expect(strongVsNormal.stuck).toBe(0);
        expect(normalVsEasy.stuck).toBe(0);
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1]);
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1] * 4);
    });
});
