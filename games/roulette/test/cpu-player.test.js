import { describe, it, expect } from 'vitest';
import Game, { totalOf, betMultiplier } from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, cpuActors, runCpuStep, decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, players, playToEnd } from './helpers.js';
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

    it('やさしい：持ち点のほとんどを、数字（ストレート）に賭ける', () => {
        let big = 0;
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed, {}, 2);
            const command = chooseCpuCommand(game, 0, PROFILES.easy);
            expect(command.type).toBe('bet');
            const straight = command.bets.every(b => b.key.startsWith('n:'));
            if (straight && totalOf(command.bets) >= 500) big++;
        }
        expect(big).toBeGreaterThan(18);
    });

    it('ふつう：外側の賭けを2〜3か所に分けて、持ち点の1割ほど。赤と黒のように、同じ組の両側は選ばない', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const game = makeGame(seed, {}, 2);
            const { bets } = chooseCpuCommand(game, 0, PROFILES.normal);
            expect(bets.length).toBeGreaterThanOrEqual(2);
            expect(bets.length).toBeLessThanOrEqual(3);
            expect(totalOf(bets)).toBeLessThanOrEqual(150);
            expect(bets.every(b => betMultiplier(b.key) <= 3)).toBe(true);
            const keys = bets.map(b => b.key);
            for (const [a, b] of [['red', 'black'], ['even', 'odd'], ['low', 'high']]) expect(keys.includes(a) && keys.includes(b)).toBe(false);
        }
    });

    it('つよい：先頭なら見送る。追う側は、最後のラウンドで追い越せる額を、当たりやすい賭けで賭ける', () => {
        const game = makeGame(3, { rounds: 10 }, 3);
        game.players[0].chips = 1500;
        expect(chooseCpuCommand(game, 0, PROFILES.strong).bets).toEqual([]);
        // 追う側：最後のラウンドで、先頭との差 200 → 外側に 205（同点は共有なので、少し上まで）
        game.round = 10;
        game.players[1].chips = 1300;
        game.players[2].chips = 1000;
        const mid = chooseCpuCommand(game, 1, PROFILES.strong);
        expect(mid.bets).toHaveLength(1);   // 先頭は 1500。差 200 で、追い越しには 205 が要る
        expect(totalOf(mid.bets)).toBe(205);
        expect(betMultiplier(mid.bets[0].key)).toBe(2);
        // 差が大きく、外側では追い越せないときは、倍率の大きい賭けを選ぶ（持ち点に収まる額）
        game.players[2].chips = 400;
        const far = chooseCpuCommand(game, 2, PROFILES.strong);
        expect(betMultiplier(far.bets[0].key)).toBeGreaterThan(2);
        expect(totalOf(far.bets)).toBeLessThanOrEqual(400);
    });

    it('つよいは、順位を見る分だけ、ふつうより勝つ。ふつうは、やさしいより勝つ（同じシードの小さな対戦）', () => {
        const result = runTables({ tables: 300, profiles: ['easy', 'normal', 'strong'], rounds: 20 });
        expect(result.stuck).toBe(0);
        expect(result.wins[2]).toBeGreaterThan(result.wins[1]);
        expect(result.wins[1]).toBeGreaterThan(result.wins[0]);
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (const seed of [7, 8, 9]) {
                const game = makeGame(seed, { rounds: 10 }, 4);
                playToEnd(game, [level, level, level, level]);
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（記録の再現がずれない）', () => {
        const a = makeGame(8, {}, 2);
        const b = makeGame(8, {}, 2);
        for (const level of Object.keys(PROFILES)) expect(chooseCpuCommand(a, 0, PROFILES[level])).toEqual(chooseCpuCommand(b, 0, PROFILES[level]));
    });

    it('持ち点が少なくても、賭けは持ち点に収まる', () => {
        for (const chips of [5, 10, 25, 95]) {
            for (const level of Object.keys(PROFILES)) {
                const game = new Game(players(2, true), { seed: 9, startChips: chips });
                const command = chooseCpuCommand(game, 0, PROFILES[level]);
                expect(totalOf(command.bets), `${level} ${chips}`).toBeLessThanOrEqual(chips);
                expect(game.applyCommand(0, command), `${level} ${chips}`).toBe(true);
            }
        }
    });

    it('手番でない席（ベット済み）や終わったゲームでは、何もしない', () => {
        const game = makeGame(10, {}, 2);
        game.applyCommand(0, { type: 'bet', bets: [] });
        expect(runCpuStep(game, 0, PROFILES.normal)).toBe(false);
        expect(cpuActors(game)).toEqual([]);
        expect(decide(createGameView(game, null), () => 0.5)).toBe(null);
    });
});
