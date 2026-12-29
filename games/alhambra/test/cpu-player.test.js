import { describe, it, expect } from 'vitest';
import Game, { TILES } from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, PROFILES, bestPayment, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setHand, snapshot } from './helpers.js';

// 試合を何度も回すテストは、試し打ちを減らす
const search = { turns: 4, samples: 2, steps: 1, takes: 1 };

describe('CPU', () => {
    it('人数と強さを変えても、最後まで終わり、手が断られない', () => {
        for (const profiles of [['easy', 'normal'], ['strong', 'easy'], ['normal', 'normal', 'easy'], ['easy', 'normal', 'easy', 'normal', 'easy', 'normal']]) {
            const r = runMatches({ games: 8, profiles, seedBase: 30, search });
            expect(r.finished).toBe(8);
            expect(r.stuck).toBe(0);
            expect(r.fallbacks).toBe(0);
        }
    });

    it('つよいは、2〜6人で本番の量の試し打ちでも最後まで終わる', () => {
        for (const n of [2, 3, 4, 5, 6]) {
            const r = runMatches({ games: 1, profiles: ['strong', ...Array(n - 1).fill('normal')], seedBase: 60 });
            expect(r.finished, `${n}人`).toBe(1);
            expect(r.fallbacks).toBe(0);
        }
    });

    it('つよいは、相手の手札・お金の山札・袋の並び・ゲームの乱数が違っても同じ手で、状態を変えない', () => {
        const a = makeGame(3, 12);
        const b = makeGame(3, 12);
        const seat = a.current;
        const other = (seat + 1) % 3;
        const size = b.players[other].hand.length;
        const pool = [...b.players[other].hand, ...b.deck.filter(c => typeof c === 'number')];
        b.players[other].hand = pool.slice(-size);
        let next = 0;
        b.deck = b.deck.map(c => (typeof c === 'number' ? pool[next++] : c));
        b.bag.reverse();
        b.random = () => { throw new Error('ゲームの乱数を使った'); };
        const before = snapshot(a);
        expect(chooseCpuCommand(a, seat, PROFILES.strong)).toEqual(chooseCpuCommand(b, seat, PROFILES.strong));
        expect(snapshot(a)).toBe(before);
    });

    it('CPU の試合は記録から再現できる（CPU はゲームの乱数を使わない）', () => {
        const game = new Game([{ name: 'A', isCPU: true, cpuLevel: 'easy' }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], { seed: 77 });
        let steps = 0;
        while (!game.isOver() && steps++ < 6000) runCpuStep(game);
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('手を決めるだけでは状態を変えず、同じ場面では同じ手を選ぶ', () => {
        const game = makeGame(3, 12);
        const seat = game.current;
        const before = snapshot(game);
        const a = chooseCpuCommand(game, seat);
        expect(snapshot(game)).toBe(before);
        expect(chooseCpuCommand(game, seat)).toEqual(a);
        expect(game.applyCommand(seat, a)).toBe(true);
    });

    it('払い方は、払い過ぎが最も少なく、枚数の少ない組', () => {
        const cards = [{ id: 1, value: 5 }, { id: 2, value: 4 }, { id: 3, value: 3 }, { id: 4, value: 9 }];
        expect(bestPayment(cards, 7)).toEqual({ ids: [2, 3], over: 0 });
        expect(bestPayment(cards, 9)).toEqual({ ids: [4], over: 0 });
        expect(bestPayment(cards, 30)).toBe(null);
    });

    it('ちょうどの額で買える欲しい建物があれば買う（見落としのない CPU）', () => {
        const game = makeGame(3, 3);
        const seat = game.current;
        const tower = TILES.find(t => t.type === 'tower' && t.cost === 12).id;
        game.market[2] = tower;
        setHand(game, seat, [['blue', 7], ['blue', 5]]);
        expect(chooseCpuCommand(game, seat, PROFILES.strong)).toMatchObject({ type: 'buy', slot: 2 });
    });

    it('normalizeLevel：古い名前を3つへ読み替える', () => {
        for (const [id, want] of [['easy', 'easy'], ['practice', 'easy'], ['novice', 'easy'], ['見習い', 'easy'], ['normal', 'normal'], ['strong', 'strong'], ['hard', 'strong'], ['expert', 'strong'], ['master', 'strong'], [undefined, 'normal'], ['x', 'normal']]) {
            expect(normalizeLevel(id)).toBe(want);
        }
    });

    it('強さの順（やさしい＜ふつう＜つよい）になっている', () => {
        const a = runMatches({ games: 30, profiles: ['easy', 'normal'], seedBase: 500 });
        expect(a.wins[1]).toBeGreaterThan(a.wins[0]);
        expect(a.totals[1].reduce((s, v) => s + v, 0)).toBeGreaterThan(a.totals[0].reduce((s, v) => s + v, 0));
        const b = runMatches({ games: 24, profiles: ['strong', 'normal'], seedBase: 1, search });
        expect(b.stuck).toBe(0);
        expect(b.wins[0]).toBeGreaterThan(b.wins[1] * 1.5);
    });
});
