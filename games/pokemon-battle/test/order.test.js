import { describe, it, expect } from 'vitest';
import { candidateOrders, isBetter, findOrder, needsSwap, CANDIDATES, ORDER_GAMES, CHECK_GAMES } from '../public/js/order.js';
import { orderHtml } from '../public/js/trial-view.js';
import { defaultTeam } from '../public/js/team.js';

const run = (steps) => {
    for (;;) {
        const { value, done } = steps.next();
        if (done) return value;
    }
};

describe('並び順を探す', () => {
    it('候補は今の並びから始まり、どれも6匹を1回ずつ。全部は試さない', () => {
        const list = candidateOrders();
        expect(list.length).toBe(CANDIDATES);
        expect(list[0]).toEqual([0, 1, 2, 3, 4, 5]);
        expect(new Set(list.map(o => o.join())).size).toBe(CANDIDATES);
        expect(list.every(o => [...o].sort().join() === '0,1,2,3,4,5')).toBe(true);
        expect(ORDER_GAMES < 1000).toBe(true);
    });

    it('偶然の範囲の差は、良いと言わない', () => {
        const games = (wins) => Array.from({ length: CHECK_GAMES }, (_, i) => i < wins);
        expect(isBetter(games(70), games(73))).toBe(false);
        expect(isBetter(games(70), games(110))).toBe(true);
        expect(isBetter(games(110), games(70))).toBe(false);
        expect(isBetter(games(150), games(150))).toBe(false);
    });

    it('並び順を直しても6割に届かないときだけ、1匹の入れ替えを勧める', () => {
        expect(needsSwap({ better: true, before: 30, after: 89, games: 150 })).toBe(true);
        expect(needsSwap({ better: true, before: 30, after: 90, games: 150 })).toBe(false);
        expect(needsSwap({ better: false, before: 51, after: 62, games: 150 })).toBe(true);
        expect(needsSwap({ better: false, before: null, after: null, games: 150, rate: 0.9 })).toBe(false);
    });

    it('同じ条件なら同じ結果で、元の編成は変えない', () => {
        const team = defaultTeam();
        const setup = { team, control: 'tactics', gym: 'g4' };
        const a = run(findOrder(setup));
        expect(run(findOrder(setup))).toEqual(a);
        expect(team).toEqual(defaultTeam());
        expect(a.better).toBe(true);
    }, 120_000); // 探索を2回回すので、遅い計算機では1分近くかかる

    it('勧めるときだけ「入れる」を出し、入れたあとは戻せる', () => {
        const team = defaultTeam();
        const result = { order: [5, 1, 2, 3, 4, 0], better: true, before: 30, after: 90, games: 150 };
        const html = orderHtml({ team, result });
        expect(html.includes('data-order="apply"') && html.includes('20%') && html.includes('60%')).toBe(true);
        expect(html.includes('data-pos')).toBe(false);
        expect(orderHtml({ team, result, applied: true }).includes('data-order="undo"')).toBe(true);
        expect(html.includes('今の並び 20%') && orderHtml({ team, result, applied: true }).includes('元の並び 20%')).toBe(true);
        const unsure = orderHtml({ team, result: { ...result, better: false } });
        expect(unsure.includes('はっきりしません') && !unsure.includes('data-order="apply"')).toBe(true);
    });
});
