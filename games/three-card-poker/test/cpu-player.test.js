import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { PROFILES, LEVELS, normalizeLevel, playsByKing, shouldPlay, adaptiveAnte, chooseCpuCommand, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { makeGame, playToEnd } from './helpers.js';
import { runTables } from '../scripts/cpu-match.mjs';

describe('CPU の強さ', () => {
    it('画面で選ぶのは3段階', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
    });

    it('古い名前や知らない名前は、3段階に読み替える', () => {
        expect(normalizeLevel('easy')).toBe('easy');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('strong')).toBe('strong');
        expect(normalizeLevel('normal')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('なにか')).toBe('normal');
    });

    it('プレイかフォールドの閾値：ふつうは K ハイ以上、つよいは Q-6-4 以上、やさしいはほぼコイン投げ', () => {
        const random = () => 0.9;   // コイン投げは「フォールド」側に固定
        expect(playsByKing(['KS', '2H', '3D'])).toBe(true);
        expect(playsByKing(['QS', '9H', '8D'])).toBe(false);
        expect(playsByKing(['3S', '3H', '2D'])).toBe(true);
        expect(shouldPlay(PROFILES.normal, ['QS', '9H', '8D'], random)).toBe(false);
        expect(shouldPlay(PROFILES.strong, ['QS', '9H', '8D'], random)).toBe(true);
        expect(shouldPlay(PROFILES.strong, ['QS', '5H', '4D'], random)).toBe(false);
        expect(shouldPlay(PROFILES.easy, ['AS', 'AH', 'KD'], random)).toBe(false);   // やさしいは、強い手でも降りることがある
    });

    it('つよいのアンティ：先に出ているほど小さく、遅れているほど大きい（終盤ほどはっきり）', () => {
        const range = { min: 10, max: 200 };
        const make = (me, rival, round, rounds = 20) => ({
            you: 0, rules: { rounds, startChips: 1000 }, round,
            players: [{ id: 0, chips: me }, { id: 1, chips: rival }]
        });
        expect(adaptiveAnte(make(1400, 1000, 18), range)).toBeLessThanOrEqual(20);
        const behind = adaptiveAnte(make(700, 1000, 18), range);
        expect(behind).toBeGreaterThan(adaptiveAnte(make(1000, 1000, 18), range));
        expect(behind).toBeGreaterThanOrEqual(100);
        // 1席だけなら、初めのチップが目標
        const alone = (me, round) => ({ you: 0, rules: { rounds: 20, startChips: 1000 }, round, players: [{ id: 0, chips: me }] });
        expect(adaptiveAnte(alone(1200, 18), range)).toBeLessThanOrEqual(20);
        expect(adaptiveAnte(alone(800, 18), range)).toBeGreaterThan(50);
        // 範囲を超えない
        expect(adaptiveAnte(make(300, 1000, 20), { min: 10, max: 50 })).toBe(50);
    });

    it('つよいは、ふつうに勝ち越し、ふつうは、やさしいに勝ち越す（同じ卓・同じシードの小さな対戦）', () => {
        const share = (a, b) => {
            const r = runTables({ tables: 400, profiles: [a, b], rounds: 20, seedBase: 700 });
            return r.wins[0] / r.finished;
        };
        expect(share('strong', 'normal')).toBeGreaterThan(0.58);
        expect(share('normal', 'easy')).toBeGreaterThan(0.58);
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (const count of [1, 3, 5]) {
                const game = makeGame(7, { rounds: 10 }, count);
                playToEnd(game, Array(count).fill(level));
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（記録の再現がずれない）', () => {
        const a = makeGame(8, {}, 2);
        const b = makeGame(8, {}, 2);
        expect(chooseCpuCommand(a, 0, PROFILES.easy)).toEqual(chooseCpuCommand(b, 0, PROFILES.easy));
    });

    it('CPU のアンティは、ふつうは 50 で一定（ペアプラスなし）。範囲の中に収まる', () => {
        const game = new Game([{ name: 'a', isCPU: true }], { seed: 9, startChips: 60 });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'bet', ante: 30, pairPlus: 0 });
        const rich = makeGame(9, {}, 1);
        expect(chooseCpuCommand(rich, 0, PROFILES.normal)).toEqual({ type: 'bet', ante: 50, pairPlus: 0 });
        expect(chooseCpuCommand(rich, 0, PROFILES.strong).pairPlus).toBe(0);
    });

    it('CPU はほかの席の札・ディーラーの札・山札を見ない（見えるのは自分の3枚だけ）', () => {
        const game = makeGame(11, {}, 3);
        game.players.forEach((_, seat) => game.applyCommand(seat, { type: 'bet', ante: 50 }));
        const view = createGameView(game, 1);
        expect(view.players[1].hand.cards.every(Boolean)).toBe(true);
        expect(view.players[0].hand.cards.every(c => c === null)).toBe(true);
        expect(view.dealer.cards.every(c => c === null)).toBe(true);
    });

    it('手番でない席（ベット済み）や終わったゲームでは、何もしない', () => {
        const game = makeGame(10, {}, 2);
        game.applyCommand(0, { type: 'bet', ante: 20 });
        expect(runCpuStep(game, 0, PROFILES.normal)).toBe(false);
        expect(cpuActors(game)).toEqual([]);
    });
});
