import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { normalizeLevel, CPU_LEVELS, PROFILES, chooseCpuCommand, runCpuStep, cpuSeat, isCpuTurn, search } from '../public/js/cpu-player.js';
import { runMatches, playMatch, MAX_STEPS } from '../scripts/cpu-match.mjs';
import { TEE_X, TEE_Y, distanceToTee } from '../public/js/physics.js';

const newGame = (seed = 1) => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed });

describe('CPU の強さ（3段階）', () => {
    it('強さは、やさしい・ふつう・つよいの3つ（id は easy・normal・strong）。知らない値は normal', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('easy')).toBe('easy');
        expect(normalizeLevel('strong')).toBe('strong');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('???')).toBe('normal');
        expect(normalizeLevel(3)).toBe('normal');
    });

    it('旧い強さの id を読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('見習い')).toBe('easy');
    });
});

describe('CPU の投げ方', () => {
    it('どの強さも、通る投げ方を選ぶ（状態は変えず、決まった入力からは同じ手を選ぶ）', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            const game = newGame(3);
            const snapshot = JSON.stringify(game.persist());
            const a = chooseCpuCommand(game, game.current, PROFILES[level]);
            const b = chooseCpuCommand(game, game.current, PROFILES[level]);
            expect(JSON.stringify(game.persist())).toBe(snapshot);
            expect(a).toEqual(b);
            expect(game.applyCommand(game.current, a), `${level}: ${game.lastError}`).toBe(true);
        }
    });

    it('手番でない席には手を選ばない。終わったゲームには CPU の番がない', () => {
        const game = newGame(4);
        expect(chooseCpuCommand(game, 1 - game.current)).toBe(null);
        expect(runCpuStep(game, PROFILES.normal, 1 - game.current)).toBe(false);
        expect(isCpuTurn(game)).toBe(true);
        game.state.result = { winners: [0], totals: [1, 0] };
        expect(cpuSeat(game)).toBe(null);
        expect(runCpuStep(game)).toBe(false);
    });

    it('人の席には動かない（CPU の席だけを動かす）', () => {
        const game = new Game([{ name: 'a' }, { name: 'b', isCPU: true }], { seed: 5 });
        expect(cpuSeat(game)).toBe(game.first === 1 ? 1 : null);
    });

    it('ふつうは、何もないシートで、ハウスの中心に近づく（ぶれを入れる前の狙い）', () => {
        const game = newGame(6);
        const best = search(game, game.current, 'draw');
        expect(distanceToTee(best.result.thrown)).toBeLessThan(0.15);
        expect(best.result.stones.length).toBe(1);
    });

    it('つよいは、相手の石がボタンにあるとき、はじき出す投げを選ぶ', () => {
        const game = newGame(7);
        game.state.first = 0;
        game.state.thrown = [2, 1];   // 席1の番
        game.state.stones = [{ id: 1, seat: 0, x: TEE_X, y: TEE_Y }, { id: 2, seat: 0, x: TEE_X + 1.0, y: TEE_Y + 0.4 }, { id: 3, seat: 1, x: TEE_X - 1.2, y: TEE_Y - 0.3 }];
        game.state.nextId = 4;
        expect(game.current).toBe(1);
        const best = search(game, 1, 'plan');
        expect(best.result.outs.some(o => o.seat === 0)).toBe(true);
    });

    it('CPU だけの試合は、必ず終局まで進み、止まらない（強さの全部の組で）', () => {
        for (const profiles of [['easy', 'easy'], ['normal', 'easy'], ['strong', 'normal'], ['random', 'random']]) {
            const { game, steps } = playMatch({ profiles, seed: 31 });
            expect(game.isOver(), profiles.join()).toBe(true);
            expect(steps).toBeLessThan(MAX_STEPS);
        }
    });
});

describe('強さの差（シード付きの小さな対戦。時計は使わない）', () => {
    it('やさしい < ふつう < つよい：得点差の平均で、上の強さが下に勝ち越す', () => {
        const normalVsEasy = runMatches({ games: 4, profiles: ['normal', 'easy'] });
        expect(normalVsEasy.points[0]).toBeGreaterThan(normalVsEasy.points[1]);
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1]);
        const strongVsNormal = runMatches({ games: 4, profiles: ['strong', 'normal'] });
        expect(strongVsNormal.points[0]).toBeGreaterThan(strongVsNormal.points[1]);
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1]);
    });
});
