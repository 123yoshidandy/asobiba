import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, simpleStrategy, dealerStrategy, basicStrategy, chooseCpuCommand, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { makeGame, playToEnd } from './helpers.js';
import { playTable } from '../scripts/cpu-match.mjs';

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

    it('やさしい：17 になるまでヒットするだけ。ダブルもスプリットもしない', () => {
        expect(dealerStrategy({ cards: ['TS', '6H'], up: '2H' })).toBe('hit');
        expect(dealerStrategy({ cards: ['TS', '7H'], up: 'TH' })).toBe('stand');
        expect(dealerStrategy({ cards: ['AS', '6H'], up: 'TH' })).toBe('stand');   // ソフト17 もスタンド
        expect(dealerStrategy({ cards: ['5S', '6H'], up: '6H', canDouble: true })).toBe('hit');
    });

    it('ふつう：簡易版。ダブルは 11 だけ、スプリットは A と 8 だけ。基本戦略とは違う手がある', () => {
        const args = { canDouble: true, canSplit: true };
        expect(simpleStrategy({ cards: ['5S', '6H'], up: '6H', ...args })).toBe('double');
        expect(simpleStrategy({ cards: ['5S', '5H'], up: '6H', ...args })).toBe('hit');     // 10 はダブルしない
        expect(simpleStrategy({ cards: ['9S', '9H'], up: '6H', ...args })).toBe('stand');   // 9 は分けない
        expect(simpleStrategy({ cards: ['8S', '8H'], up: 'TH', ...args })).toBe('split');
        expect(simpleStrategy({ cards: ['AS', '6H'], up: '6H', ...args })).toBe('hit');     // ソフト17 はダブルしない
        expect(basicStrategy({ cards: ['AS', '6H'], up: '6H', ...args })).toBe('double');
        expect(simpleStrategy({ cards: ['TS', '2H'], up: '4H', ...args })).toBe('stand');
    });

    it('つよいは、チップが多く残る（同じ席数・同じシードで、やさしいより増える）', () => {
        // 賭けた額が違うので、還元率で比べる。運の要素が大きいので、数万ラウンド規模の比較は scripts/cpu-match.mjs で行う
        const rate = (profile) => {
            let net = 0;
            let wagered = 0;
            for (let i = 0; i < 60; i++) {
                const game = playTable({ profiles: [profile, profile, profile], seed: 500 + i, rounds: 120 });
                game.players.forEach(p => {
                    net += p.chips - 1e9;
                    wagered += game.wagered[p.id];
                });
            }
            return net / wagered;
        };
        expect(rate('strong')).toBeGreaterThan(rate('easy'));
        expect(rate('normal')).toBeGreaterThan(rate('easy'));
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (const decks of [1, 6]) {
                const game = makeGame(7, { decks, rounds: 10 }, 4);
                playToEnd(game, [level, level, level, level].map(() => level));
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（記録の再現がずれない）', () => {
        const a = makeGame(8, {}, 2);
        const b = makeGame(8, {}, 2);
        expect(chooseCpuCommand(a, 0, PROFILES.easy)).toEqual(chooseCpuCommand(b, 0, PROFILES.easy));
    });

    it('CPU のベットは、やさしい以外は一定。範囲の中に収まる', () => {
        const game = new Game([{ name: 'a', isCPU: true }], { seed: 9, startChips: 30 });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'bet', amount: 30 });
        const rich = makeGame(9, {}, 1);
        expect(chooseCpuCommand(rich, 0, PROFILES.normal)).toEqual({ type: 'bet', amount: 50 });
    });

    it('手番でない席（ベット済み）や終わったゲームでは、何もしない', () => {
        const game = makeGame(10, {}, 2);
        game.applyCommand(0, { type: 'bet', amount: 20 });
        expect(runCpuStep(game, 0, PROFILES.normal)).toBe(false);
        expect(cpuActors(game)).toEqual([]);
    });
});
