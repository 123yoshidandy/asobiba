import { describe, it, expect, beforeEach } from 'vitest';
import { CHALLENGES, conditionText, violations, loadChallenges, recordChallenge, challengeTally, CHALLENGE_KEY } from '../public/js/challenges.js';
import { STAGES, BASE_COUNT, judge, PROGRESS_KEY } from '../public/js/stages.js';
import { decodeTactic } from '../public/js/codec.js';
import { emptyTactic, normalizeTactic } from '../public/js/rules.js';
import { SOLUTIONS } from './stage-solutions.js';
import { CHALLENGE_SOLUTIONS } from './challenge-solutions.js';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};

const rule = (act, when = [{ k: 'always' }], on = true) => ({ on, when, act, wait: 0 });
const spawn = (unit) => ({ k: 'spawn', unit, at: 'random' });
const tactic = (rules, formations = []) => normalizeTactic({ ...emptyTactic(), rules, formations });
const linesOf = (c, t) => violations(c, t).map((v) => v.line);

describe('しばり挑戦の条件', () => {
    it('全員に1つずつあり、同じ条件は3人まで', () => {
        expect(Object.keys(CHALLENGES).sort()).toEqual(STAGES.map((s) => s.id).sort());
        const texts = Object.values(CHALLENGES).map(conditionText);
        for (const text of texts) expect(texts.filter((t) => t === text).length).toBeLessThanOrEqual(3);
    });

    it('切った行と、使っていない編成は数えない', () => {
        const t = tactic([rule(spawn('infantry'), undefined, false), rule(spawn('tank'))], [[{ type: 'infantry', y: 50 }]]);
        expect(violations({ k: 'ban', type: 'infantry' }, t)).toEqual([]);
        expect(violations({ k: 'lines', n: 1 }, t)).toEqual([]);
    });

    it('ランダムの出撃は、どの兵種も出すものとして扱う', () => {
        const t = tactic([rule(spawn('tank')), rule(spawn('random'))]);
        expect(linesOf({ k: 'ban', type: 'bomber' }, t)).toEqual([1]);
        expect(linesOf({ k: 'types', n: 2 }, t)).toEqual([1]);
    });

    it('合わない行を出す', () => {
        const t = tactic([
            rule(spawn('tank')), rule({ k: 'formation', i: 0 }, [{ k: 'chance', n: 20 }]), rule(spawn('cannon'))
        ], [[{ type: 'infantry', y: 40 }, { type: 'rocket', y: 60 }]]);
        expect(linesOf({ k: 'ban', type: 'infantry' }, t)).toEqual([1]);
        expect(linesOf({ k: 'noFormation' }, t)).toEqual([1]);
        expect(linesOf({ k: 'noChance' }, t)).toEqual([1]);
        expect(linesOf({ k: 'types', n: 2 }, t)).toEqual([1, 2]);
        expect(linesOf({ k: 'lines', n: 2 }, t)).toEqual([2]);
    });

    it.each(STAGES.map((s) => [s.id, s]))('%s：条件を守って突破できる戦術がある', (id, stage) => {
        const t = decodeTactic(CHALLENGE_SOLUTIONS[id]);
        expect(violations(CHALLENGES[id], t)).toEqual([]);
        expect(judge(stage, t).cleared).toBe(true);
    });

    it('勝ち抜きの解の例が、そのまま通る条件は少ない', () => {
        const passed = STAGES.filter((s) => {
            const t = decodeTactic(SOLUTIONS[s.id]);
            return violations(CHALLENGES[s.id], t).length === 0 && judge(s, t).cleared;
        });
        expect(passed.length).toBeLessThanOrEqual(5);
    });
});

describe('達成の保存', () => {
    beforeEach(() => data.clear());

    it('壊れた値は捨て、星の保存は変えない', () => {
        for (const text of ['{', 'null', '3', '{"done":5}', '{"done":["nothing",3]}']) {
            data.set(CHALLENGE_KEY, text);
            expect(loadChallenges()).toEqual([]);
        }
        expect(recordChallenge('wave')).toEqual(['wave']);
        expect(recordChallenge('wave')).toEqual(['wave']);
        expect(recordChallenge('nothing')).toEqual(['wave']);
        expect(loadChallenges()).toEqual(['wave']);
        expect(data.has(PROGRESS_KEY)).toBe(false);
    });
});

describe('達成の数', () => {
    const base = STAGES.slice(0, BASE_COUNT).map((s) => s.id);
    const upperId = STAGES[BASE_COUNT].id;

    it('1人も突破していなければ出さない。分母は、上級編が開くまでは手前の人数', () => {
        expect(challengeTally([], {}, false)).toBeNull();
        expect(challengeTally([], { wave: 1 }, false)).toEqual({ done: 0, total: BASE_COUNT });
        expect(challengeTally(['wave', upperId], { wave: 3 }, false)).toEqual({ done: 1, total: BASE_COUNT });
        const progress = Object.fromEntries(base.map((id) => [id, 1]));
        expect(challengeTally(['wave', upperId], progress, true)).toEqual({ done: 2, total: STAGES.length });
    });
});
