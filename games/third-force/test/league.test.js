import { describe, it, expect } from 'vitest';
import { pairsOf, playPair, standings, gameToWatch, sanitizeSelection, GAMES_PER_PAIR, MAX_ENTRIES } from '../public/js/league.js';
import { runBattle } from '../public/js/battle.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';

const { sample, random } = BUILTIN;
const SEEDS = [101, 202];

describe('総当たり', () => {
    it('組は、全部の組み合わせを1回ずつ', () => {
        expect(pairsOf(2)).toEqual([[0, 1]]);
        expect(pairsOf(8).length).toBe(28);
    });

    it('同じ組なら、同じ結果になる', () => {
        expect(playPair(sample, random)).toEqual(playPair(sample, random));
        expect(playPair(sample, random).length).toBe(GAMES_PER_PAIR);
    });

    it('渡す順を入れ替えると、同じ対戦を逆から見た結果になる', () => {
        const forward = playPair(sample, random, SEEDS);
        const back = playPair(random, sample, SEEDS);
        expect(back).toEqual(forward.map((g) => ({ seed: g.seed, seat: 1 - g.seat, result: g.result === 0 ? 0 : -g.result })));
    });

    it('席と勝ち負けは、対戦を流し直した結果と合う', () => {
        for (const g of playPair(sample, random, SEEDS)) {
            const { winner } = runBattle({ seed: g.seed, tactics: g.seat === 0 ? [sample, random] : [random, sample] });
            expect(g.result).toBe(winner === null ? 0 : winner === g.seat ? 1 : -1);
        }
    });

    it('自分どうしは、勝ちと負けが同じ数になる', () => {
        const games = playPair(sample, structuredClone(sample), SEEDS);
        expect(games.filter((g) => g.result > 0).length).toBe(games.filter((g) => g.result < 0).length);
    });

    it('順位は勝ち点の順で、苦手な相手と見る1戦を出す', () => {
        const game = (result, seed) => ({ seed, seat: 0, result });
        const pairs = [[game(1, 1), game(-1, 2)], [game(1, 1), game(1, 2)], [game(0, 1), game(0, 2)]]; // 0-1, 0-2, 1-2
        const { cells, rows } = standings(3, pairs);
        expect(rows.map((r) => [r.index, r.points, r.rank])).toEqual([[0, 3, 1], [1, 2, 2], [2, 1, 3]]);
        expect(rows.find((r) => r.index === 0).worst).toBe(1);
        expect(rows.find((r) => r.index === 2).worst).toBe(0);
        expect(cells[1][0].wins).toBe(1);
        expect(gameToWatch(cells[0][1]).seed).toBe(2);
        expect(gameToWatch(cells[0][2]).seed).toBe(1);
        expect(standings(2, [[game(1, 1)]]).rows[0].worst).toBe(null);
    });

    it('壊れた保存は捨て、消えた戦術は外す', () => {
        const available = ['b:sample', 'b:random', 't1'];
        for (const bad of [null, undefined, 3, 'b:sample', { a: 1 }]) expect(sanitizeSelection(bad, available)).toEqual([]);
        expect(sanitizeSelection(['t1', 'gone', 5, null, 't1', 'b:random'], available)).toEqual(['t1', 'b:random']);
        const many = Array.from({ length: 12 }, (_, i) => `t${i}`);
        expect(sanitizeSelection(many, many).length).toBe(MAX_ENTRIES);
    });
});
