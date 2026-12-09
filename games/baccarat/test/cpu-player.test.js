import { describe, it, expect } from 'vitest';
import Game, { SPOTS, betsTotal } from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, safeBet, chooseCpuCommand, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { makeGame, playToEnd, dealWith } from './helpers.js';
import { playTable, runTables } from '../scripts/cpu-match.mjs';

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

    it('やさしい：賭け先も額もでたらめ。ふつう：バンカー。つよい：期待値の高い側', () => {
        const kinds = new Set();
        for (let seed = 1; seed < 60; seed++) {
            const bets = chooseCpuCommand(makeGame(seed, {}, 1), 0, PROFILES.easy).bets;
            SPOTS.forEach(spot => { if (bets[spot] > 0) kinds.add(spot); });
        }
        expect(kinds.size).toBeGreaterThanOrEqual(4);
        expect(chooseCpuCommand(makeGame(1, {}, 1), 0, PROFILES.normal).bets).toMatchObject({ banker: 50, player: 0 });
        expect(chooseCpuCommand(makeGame(1, {}, 1), 0, PROFILES.strong).bets).toMatchObject({ banker: 50 });
        expect(chooseCpuCommand(makeGame(1, { commission: 'none' }, 1), 0, PROFILES.strong).bets).toMatchObject({ player: 50 });
    });

    it('ふつうは、負けるたびに賭け額を上げる。つよいは、負けが続いても上げない', () => {
        const lose = ['4S', 'KC', '3H', '9D'];   // バンカーの勝ち → プレイヤーに賭けると負け
        const game = makeGame(3, { rounds: 10 }, 2);
        game.players.forEach(p => { p.isCPU = true; });
        for (let round = 0; round < 3; round++) {
            dealWith(game, lose, [{ player: 50 }, { player: 50 }]);
            game.applyCommand(0, { type: 'next' });
            game.applyCommand(1, { type: 'next' });
        }
        expect(game.players[0].lossStreak).toBe(3);
        expect(chooseCpuCommand(game, 0, PROFILES.normal).bets.banker).toBe(200);
        expect(chooseCpuCommand(game, 0, PROFILES.strong).bets.banker).toBe(50);
    });

    it('つよいは、勝っているとき、残りのラウンドで負け切っても初期チップを割らない額まで落とす', () => {
        expect(safeBet(1000, 1000, 10)).toBe(0);
        expect(safeBet(1300, 1000, 5)).toBe(59);
        expect(safeBet(1100, 1000, 10)).toBe(9);
        const game = makeGame(4, { rounds: 20 }, 1);
        game.players[0].chips = 1060;
        game.round = 16;      // 残り 5 ラウンド（lead 60 → 安全な額は 11）
        expect(chooseCpuCommand(game, 0, PROFILES.strong).bets.banker).toBe(11);
        game.players[0].chips = 800;
        expect(chooseCpuCommand(game, 0, PROFILES.strong).bets.banker).toBe(50);   // 負けているときは上げも下げもしない
    });

    it('やさしい < ふつう < つよい（同じシードの卓で、チップの増減と勝率が上がる）', () => {
        const r = runTables({ tables: 2400, profiles: ['easy', 'normal', 'strong'], rounds: 20 });
        const mean = r.net.map(n => n / r.finished);
        const win = r.wins.map(w => w / r.finished);
        expect(mean[2]).toBeGreaterThan(mean[1]);
        expect(mean[1]).toBeGreaterThan(mean[0]);
        expect(win[2]).toBeGreaterThan(win[1] + 0.05);
        expect(win[1]).toBeGreaterThan(win[0] + 0.05);
        expect(r.stuck).toBe(0);
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (const decks of [1, 8]) {
                const game = makeGame(7, { decks, rounds: 10 }, 4);
                playToEnd(game, [level, level, level, level]);
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（記録の再現がずれない）', () => {
        const a = makeGame(8, {}, 2);
        const b = makeGame(8, {}, 2);
        expect(chooseCpuCommand(a, 0, PROFILES.easy)).toEqual(chooseCpuCommand(b, 0, PROFILES.easy));
    });

    it('賭けは、範囲の中に収まる（チップが少なくても）', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game([{ name: 'a', isCPU: true }], { seed: 9, startChips: 30 });
            const bets = chooseCpuCommand(game, 0, PROFILES[level]).bets;
            expect(betsTotal(bets)).toBeGreaterThanOrEqual(10);
            expect(betsTotal(bets)).toBeLessThanOrEqual(30);
        }
    });

    it('ベット済みの席や終わったゲームでは、何もしない', () => {
        const game = makeGame(10, {}, 2);
        game.applyCommand(0, { type: 'bet', bets: { player: 20 } });
        expect(runCpuStep(game, 0, PROFILES.normal)).toBe(false);
        expect(cpuActors(game)).toEqual([]);
        expect(playTable({ profiles: ['strong'], seed: 1, rounds: 3 }).isOver()).toBe(true);
    });
});
