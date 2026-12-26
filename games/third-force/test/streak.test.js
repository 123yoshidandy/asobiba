import { describe, it, expect, beforeEach } from 'vitest';
import { STREAK_KEY, streakOpen, streakStage, fightAt, beatenOf, streakOver, loadStreak, recordStreak, runStreak } from '../public/js/streak.js';
import { STAGES, BASE_COUNT, PROGRESS_KEY } from '../public/js/stages.js';
import { HINT_SEEDS } from '../public/js/cpu-suggest.js';
import { CARD_SEEDS } from '../public/js/card.js';
import { LEAGUE_SEEDS } from '../public/js/league.js';
import { PUZZLES } from '../public/js/puzzles.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';
import { draftRecord, draftOrigin } from '../public/js/storage.js';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};
beforeEach(() => data.clear());

// Worker が使えない環境として、画面の側で1人ずつ流す
const run = (tactic) => new Promise((resolve, reject) => {
    const fights = [];
    runStreak(tactic, (fight) => {
        fights.push(fight);
        if (streakOver(fights)) resolve(fights);
    }, reject, () => { throw new Error('no worker'); });
});

describe('連破', () => {
    it('上の12人を全員突破すると開く', () => {
        const stars = Object.fromEntries(STAGES.slice(0, BASE_COUNT).map((s) => [s.id, 1]));
        expect(streakOpen({})).toBe(false);
        expect(streakOpen({ ...stars, [STAGES[BASE_COUNT - 1].id]: 0 })).toBe(false);
        expect(streakOpen(stars)).toBe(true);
    });

    it('シードは、勝ち抜き・ヒント・通信簿・総当たり・詰め戦術と重ならない', () => {
        const mine = STAGES.flatMap((s) => streakStage(s).seeds);
        expect(new Set(mine).size).toBe(STAGES.length * 3);
        const others = new Set([...STAGES.flatMap((s) => s.seeds), ...HINT_SEEDS.search, ...HINT_SEEDS.check, ...CARD_SEEDS, ...LEAGUE_SEEDS, ...PUZZLES.flatMap((p) => p.seeds)]);
        expect(mine.some((seed) => others.has(seed))).toBe(false);
    });

    it('1人目から順に進み、2勝できなかった相手で止まる。同じ戦術なら同じ結果', async () => {
        const fights = await run(BUILTIN.sample);
        const n = beatenOf(fights);
        expect(fights.map((f) => f.id)).toEqual(STAGES.slice(0, fights.length).map((s) => s.id));
        expect(fights).toHaveLength(Math.min(n + 1, STAGES.length));
        for (const [i, fight] of fights.entries()) {
            expect(fight.games).toHaveLength(3);
            expect(fight.cleared).toBe(fight.games.filter((g) => g.winner === 0).length >= 2);
            expect(fight.cleared).toBe(i < n);
        }
        expect(await run(BUILTIN.sample)).toEqual(fights);
        expect(fightAt(BUILTIN.sample, 0)).toEqual(fights[0]);
    });

    it('人数が増えたときだけ、記録と戦術を書き換える', () => {
        expect(recordStreak(0, BUILTIN.random)).toBe(0);
        expect(loadStreak()).toBe(null);
        expect(recordStreak(3, BUILTIN.sample)).toBe(0);
        expect(recordStreak(3, BUILTIN.offense)).toBe(3);
        expect(recordStreak(2, BUILTIN.offense)).toBe(3);
        expect(loadStreak()).toEqual({ n: 3, tactic: BUILTIN.sample });
        expect(recordStreak(5, BUILTIN.offense)).toBe(3);
        expect(loadStreak()).toEqual({ n: 5, tactic: BUILTIN.offense });
    });

    it('壊れた保存は、記録がないものとして読む', () => {
        for (const broken of ['{', '1', 'null', '{"n":0}', '{"n":99,"tactic":{}}', '{"n":2}', '{"n":2,"tactic":{"rules":5}}', '{"n":"2","tactic":{"rules":[]}}']) {
            data.set(STREAK_KEY, broken);
            expect(loadStreak()).toBe(null);
        }
    });

    it('連破のほかの保存には触れない', async () => {
        const kept = { [PROGRESS_KEY]: '{"v":1,"stars":{"wave":1}}', 'thirdforce.save': '{"kind":"x"}', 'thirdforce.minlines': '{}' };
        for (const [k, v] of Object.entries(kept)) data.set(k, v);
        const fights = await run(BUILTIN.sample);
        recordStreak(beatenOf(fights), BUILTIN.sample);
        expect([...data.keys()].sort()).toEqual([...Object.keys(kept), STREAK_KEY].sort());
        for (const [k, v] of Object.entries(kept)) expect(data.get(k)).toBe(v);
    });

    it('直している途中の下書きは、連破から来たことを覚える', () => {
        const origin = (save) => draftOrigin(save, (id) => id === 'edge', () => false);
        const save = draftRecord({ id: null, draft: {}, stage: 'edge', streak: true });
        expect(origin(save)).toEqual({ stage: 'edge', bind: false, league: false, level: null, streak: true });
        expect(origin(draftRecord({ id: null, draft: {} })).streak).toBeUndefined();
    });
});
