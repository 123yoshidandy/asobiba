import { describe, it, expect, beforeEach } from 'vitest';
import { PUZZLES, PUZZLES_KEY, AHEAD, puzzleById, buildTactic, playPuzzle, loadSolved, markSolved, openCount } from '../public/js/puzzles.js';
import { normalizeTactic } from '../public/js/rules.js';
import { countPuzzle, orderMatters } from '../scripts/puzzle-count.mjs';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};

describe('詰め戦術の問題', () => {
    it('12問。相手はエディタで作れる形で、カードは5〜7枚、行数は2〜4、対戦は1〜3戦', () => {
        expect(PUZZLES).toHaveLength(12);
        expect(new Set(PUZZLES.map((p) => p.id)).size).toBe(12);
        for (const p of PUZZLES) {
            expect(normalizeTactic(p.foe)).toEqual(p.foe);
            expect(p.cards.length).toBeGreaterThanOrEqual(5);
            expect(p.cards.length).toBeLessThanOrEqual(7);
            expect(new Set(p.cards.map((c) => JSON.stringify(c))).size).toBe(p.cards.length);
            expect(p.slots).toBeGreaterThanOrEqual(2);
            expect(p.slots).toBeLessThanOrEqual(4);
            expect(p.seeds.length).toBeGreaterThanOrEqual(1);
            expect(p.seeds.length).toBeLessThanOrEqual(3);
            expect(p.why).not.toBe('');
            for (let i = 0; i < p.cards.length; i++) expect(buildTactic(p, [i])).not.toBeNull();
        }
    });

    it.each(PUZZLES.map((p) => [p.id, p]))('%s：解の例は全勝し、ありがちな外れは勝てない', (id, p) => {
        expect(playPuzzle(p, buildTactic(p, p.solution)).solved).toBe(true);
        expect(playPuzzle(p, buildTactic(p, p.miss)).solved).toBe(false);
    });

    // 全部の並びを数えるのは、軽い問題だけ（全問は scripts/puzzle-count.mjs）
    it.each([['guard', 1], ['sky', 2]])('%s：正解は %i 通りで、並び順が効く', (id, n) => {
        const { total, solutions } = countPuzzle(puzzleById(id));
        expect(total).toBe(36);
        expect(solutions).toHaveLength(n);
        expect(orderMatters(solutions)).toBe(true);
    });

    it('行の数を超える・重なる・ない番号の並びは、組めない', () => {
        const p = PUZZLES[0];
        for (const picks of [[], [0, 1, 2], [1, 1], [99]]) expect(buildTactic(p, picks)).toBeNull();
    });
});

describe('詰め戦術の進み方', () => {
    beforeEach(() => data.clear());
    const ids = PUZZLES.map((p) => p.id);

    it('解いた中でいちばん先の3問先まで選べる', () => {
        expect(openCount([])).toBe(AHEAD);
        expect(openCount([ids[0]])).toBe(4);
        expect(openCount([ids[4], ids[1]])).toBe(8);
        expect(openCount([ids[11]])).toBe(12);
    });

    it('解いた問題が残り、壊れた値は捨てる', () => {
        for (const text of ['{', 'null', '3', '{"done":5}', '{"done":["x"]}']) {
            data.set(PUZZLES_KEY, text);
            expect(loadSolved()).toEqual([]);
        }
        markSolved(ids[2]);
        markSolved(ids[0]);
        markSolved(ids[0]);
        markSolved('nothing');
        expect(loadSolved()).toEqual([ids[0], ids[2]]);
    });

    it('ほかの成績や戦術の保存は変えない', () => {
        const others = ['thirdforce.stages', 'thirdforce.challenges', 'thirdforce.command', 'thirdforce.minlines', 'thirdforce.draft', 'thirdforce.save', 'thirdforce.rulesets'];
        for (const key of others) data.set(key, key);
        const p = PUZZLES[0];
        playPuzzle(p, buildTactic(p, p.solution));
        markSolved(p.id);
        for (const key of others) expect(data.get(key)).toBe(key);
        expect([...data.keys()].sort()).toEqual([...others, PUZZLES_KEY].sort());
    });
});
