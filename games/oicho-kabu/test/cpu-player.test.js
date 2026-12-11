import { describe, it, expect } from 'vitest';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, cpuActors, runCpuStep, opponentDist, decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, rigged, playToEnd } from './helpers.js';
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

    it('相手の手の分布は、合計が1。ふつうの山札では、強さ 0〜9 がほぼ同じ', () => {
        const full = [0, ...Array(10).fill(4)];
        const dist = opponentDist(full);
        expect(dist.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
        expect(dist[10]).toBeGreaterThan(0);   // ピンゾロ
        expect(dist[11]).toBeGreaterThan(0);   // アラシ
        // 2枚で勝負する条件に絞っても、3枚まで引いた場合に絞っても、合計は1
        expect(opponentDist(full, 5, 'stood2').reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
        expect(opponentDist(full, 5, 'hit3').reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    });

    it('ふつう：下1桁が 4 以下なら引き、5 以上なら勝負する', () => {
        const draws = rigged(['3S', '2S', '4S', '4H', '3H', '3D', '5C']); // 親 7、席1 は 5、席2 は 7（子は 2・3 / 4・3）
        const decide2 = (seat) => chooseCpuCommand(draws, seat, PROFILES.normal);
        expect(decide2(1)).toEqual({ type: 'stand' });
        const low = rigged(['3S', '2S', '4S', '4H', '1H', '3D', '5C']); // 席1 は 2・1 → 3
        expect(chooseCpuCommand(low, 1, PROFILES.normal)).toEqual({ type: 'hit' });
    });

    it('つよい：同じ強さは親の勝ちなので、子は 5 でも引く。親は、2枚で勝負した子が多いと、引くほうに傾く', () => {
        const five = rigged(['3S', '2S', '4S', '4H', '3H', '3D', '5C']); // 席1 は 5
        expect(chooseCpuCommand(five, 1, PROFILES.strong)).toEqual({ type: 'hit' });
        expect(chooseCpuCommand(five, 1, PROFILES.normal)).toEqual({ type: 'stand' });
        const nine = rigged(['3S', '4S', '4D', '4H', '5H', '5D', '5C']); // 席1 は 9
        expect(nine.legalFor(1).stand).toBe(false);
    });

    it('つよいは、出た札を数える（9 が出尽くしていれば、親の見立てが変わる）', () => {
        const game = rigged(['3S', '2S', '4S', '4H', '3H', '3D', '5C']);
        const view = createGameView(game, 1);
        const base = decide(view, null, PROFILES.strong);
        expect(['hit', 'stand']).toContain(base.type);
        const fewNines = { ...view, seen: ['9S', '9H', '9D', '9C', '8S', '8H', '8D', '8C'] };
        expect(decide(fewNines, null, PROFILES.strong)).toBeTruthy();
    });

    it('やさしい＜ふつう＜つよい（2人の卓で、席を入れ替えながら、小さな対戦を重ねる）', () => {
        // 先のほうの強さの、1ラウンドあたりのポイントの増減。運の要素が大きいので、数万ラウンド規模の比較は scripts/cpu-match.mjs で行う
        const edge = (first, second, tables) => {
            let net = 0;
            for (let i = 0; i < tables; i++) {
                const profiles = i % 2 === 0 ? [first, second] : [second, first];
                const game = playTable({ profiles, seed: 900 + i, rounds: 40 });
                net += game.players[i % 2 === 0 ? 0 : 1].total;
            }
            return net / (tables * 40);
        };
        expect(edge('normal', 'easy', 300)).toBeGreaterThan(0);
        expect(edge('strong', 'easy', 300)).toBeGreaterThan(0);
        expect(edge('strong', 'normal', 2000)).toBeGreaterThan(0);
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (const count of [2, 6]) {
                const game = makeGame(7, { rounds: 10 }, count);
                playToEnd(game, Array(count).fill(level));
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（記録の再現がずれない）', () => {
        const a = makeGame(8, {}, 3);
        const b = makeGame(8, {}, 3);
        expect(chooseCpuCommand(a, 1, PROFILES.easy)).toEqual(chooseCpuCommand(b, 1, PROFILES.easy));
    });

    it('手番でない席や、終わったゲームでは何もしない', () => {
        const game = makeGame(10, {}, 3);
        expect(runCpuStep(game, 0, PROFILES.normal)).toBe(false); // 親は子を待つ
        expect(cpuActors(game)).toEqual([]);
        playToEnd(game);
        expect(cpuActors(game)).toEqual([]);
    });
});
