import { describe, it, expect, beforeEach } from 'vitest';
import { ARM_TYPES } from '../public/js/arms.js';
import { STAGES, BASE_COUNT, STAR_LINES, judge, loadProgress, recordStage, isOpen, upperOpen, allCleared, totalStars, PROGRESS_KEY, countFailures } from '../public/js/stages.js';
import { observe, summarize, report, MONEY_LEFT, lossReason } from '../public/js/report.js';
import { normalizeTactic, emptyTactic } from '../public/js/rules.js';
import { decodeTactic, encodeTactic } from '../public/js/codec.js';
import { runBattle } from '../public/js/battle.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';
import { SOLUTIONS } from './stage-solutions.js';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};

describe('勝ち抜きの相手', () => {
    it('12 人と上級編の 6 人で、id とシードが重ならず、戦術はエディタで作れる形', () => {
        expect(BASE_COUNT).toBe(12);
        expect(STAGES.length).toBe(18);
        expect(STAGES.slice(0, BASE_COUNT).every((s) => !s.tactic.boost)).toBe(true);
        expect(STAGES.slice(BASE_COUNT).every((s) => s.tactic.boost)).toBe(true);
        expect(new Set(STAGES.map((s) => s.id)).size).toBe(STAGES.length);
        expect(new Set(STAGES.flatMap((s) => s.seeds)).size).toBe(STAGES.length * 3);
        for (const stage of STAGES) {
            expect(normalizeTactic(stage.tactic)).toEqual(stage.tactic);
            expect(decodeTactic(encodeTactic(stage.tactic))).toEqual(stage.tactic);
            expect(stage.quote && stage.hint && stage.who).toBeTruthy();
        }
    });

    it.each(STAGES.map((s) => [s.id, s]))('%s：3戦全勝して星3つを取れる戦術がある', (id, stage) => {
        const tactic = decodeTactic(SOLUTIONS[id]);
        expect(tactic.rules.length).toBeLessThanOrEqual(STAR_LINES);
        const series = judge(stage, tactic);
        expect(series.wins).toBe(3);
        expect(series.stars).toBe(3);
    });

    it('1つの戦術の写しだけでは、全員は突破できない', () => {
        const tactics = [...Object.values(SOLUTIONS).map(decodeTactic), ...Object.values(BUILTIN)];
        for (const tactic of tactics) {
            expect(STAGES.slice(0, BASE_COUNT).filter((s) => judge(s, tactic).cleared).length).toBeLessThan(BASE_COUNT);
            expect(STAGES.slice(BASE_COUNT).filter((s) => judge(s, tactic).cleared).length).toBeLessThan(STAGES.length - BASE_COUNT);
        }
    }, 120000);
});

describe('突破の判定', () => {
    it('同じ戦術なら同じ結果で、2勝で突破', () => {
        const [stage] = STAGES;
        const a = judge(stage, BUILTIN.sample);
        expect(judge(stage, BUILTIN.sample)).toEqual(a);
        expect(a.cleared).toBe(a.wins >= 2);
        expect(a.games).toHaveLength(3);
        expect(a.games[0].winner).toBe(runBattle({ seed: stage.seeds[0], tactics: [BUILTIN.sample, stage.tactic] }).winner);
    });

    it('何もしない戦術は突破できず、星もない', () => {
        const idle = normalizeTactic({ ...emptyTactic(), rules: [] });
        const series = judge(STAGES[0], idle);
        expect(series.cleared).toBe(false);
        expect(series.stars).toBe(0);
    });
});

describe('進み具合の保存', () => {
    beforeEach(() => data.clear());

    it('壊れた値でも開ける', () => {
        for (const text of ['{', 'null', '3', '[]', '{"stars":5}', '{"stars":{"wave":9,"nothing":1}}']) {
            data.set(PROGRESS_KEY, text);
            expect(loadProgress()).toEqual({});
        }
    });

    it('突破すると次が開き、星は多い方を残す', () => {
        let progress = loadProgress();
        expect(isOpen(progress, 0)).toBe(true);
        expect(isOpen(progress, 1)).toBe(false);
        progress = recordStage(progress, STAGES[0].id, 0);
        expect(isOpen(progress, 1)).toBe(false);
        progress = recordStage(progress, STAGES[0].id, 3);
        progress = recordStage(progress, STAGES[0].id, 1);
        expect(isOpen(progress, 1)).toBe(true);
        expect(isOpen(progress, 2)).toBe(false);
        expect(loadProgress()).toEqual({ [STAGES[0].id]: 3 });
        expect(totalStars(progress)).toBe(3);
    });
});

describe('並びを変える前の保存', () => {
    const open = (ids, id) => isOpen(Object.fromEntries(ids.map((i) => [i, 1])), STAGES.findIndex((s) => s.id === id));
    const upToAir = ['wave', 'edge', 'wall', 'sky', 'decoy', 'air'];

    it('前に挑めた相手は閉じず、突破した相手はいつでも挑める', () => {
        expect(open(upToAir, 'tide')).toBe(true);
        expect(open(upToAir, 'fort')).toBe(true);
        expect(open([...upToAir, 'tide'], 'charge')).toBe(true);
        expect(open([...upToAir, 'tide'], 'tide')).toBe(true);
        expect(open(upToAir, 'range')).toBe(false);
        const base = STAGES.slice(0, BASE_COUNT).map((s) => s.id);
        expect(open(base, 'rush')).toBe(true);
        expect(open(base, 'turn')).toBe(true);
        expect(open([...base, 'rush'], 'mirror')).toBe(true);
    });
});

describe('上級編', () => {
    beforeEach(() => data.clear());
    const cleared = (list) => Object.fromEntries(list.map((s) => [s.id, 1]));

    it('12 人を全員突破すると開き、前の版の保存もそのまま読める', () => {
        const almost = cleared(STAGES.slice(0, BASE_COUNT - 1));
        expect(upperOpen(almost)).toBe(false);
        expect(isOpen(almost, BASE_COUNT)).toBe(false);
        data.set(PROGRESS_KEY, JSON.stringify({ v: 1, stars: cleared(STAGES.slice(0, BASE_COUNT)) }));
        const progress = loadProgress();
        expect(totalStars(progress)).toBe(BASE_COUNT);
        expect(upperOpen(progress)).toBe(true);
        expect(isOpen(progress, BASE_COUNT)).toBe(true);
        // 2人目は、前の並びの1人目だったので開いている
        expect(isOpen(progress, BASE_COUNT + 2)).toBe(false);
        const next = recordStage(progress, STAGES[BASE_COUNT + 1].id, 2);
        expect(isOpen(next, BASE_COUNT + 2)).toBe(true);
        expect(allCleared(next)).toBe(false);
        expect(allCleared(cleared(STAGES))).toBe(true);
        expect(loadProgress()).toEqual(next);
    });
});

describe('負けた理由のまとめ', () => {
    const idle = normalizeTactic({ ...emptyTactic(), rules: [{ on: true, when: [{ k: 'money', op: 'ge', n: 20000 }], act: { k: 'save' }, wait: 0 }] });

    it('攻撃された兵種・余ったお金・動かなかった行・相手の割合を出す', () => {
        const { lines, mix } = report(STAGES[0], normalizeTactic({ ...emptyTactic(), rules: [] }));
        expect(lines.join('\n')).toContain('陣地を攻撃された：歩兵');
        expect(lines.join('\n')).toContain('歩兵も爆撃機も出していない');
        expect(lines.join('\n')).toContain('お金が平均');
        expect(mix).toEqual([{ type: 'infantry', percent: 100 }]);
        expect(report(STAGES[0], idle).lines.join('\n')).toContain('一度も動かなかったルール：1行目');
    });

    it('倒した相手を数え、数える流し直しは対戦の結果を変えない', () => {
        const stage = STAGES[2];
        const tactics = [BUILTIN.random, stage.tactic];
        const tally = observe({ seed: stage.seeds[0], tactics });
        const battle = runBattle({ seed: stage.seeds[0], tactics });
        expect(tally.winner).toBe(battle.winner);
        const killed = Object.values(tally.killers).reduce((a, b) => a + b, 0);
        expect(killed).toBeGreaterThan(0);
        expect(killed).toBeLessThanOrEqual(battle.sides[0].stats.lost);
        expect(summarize([tally], tactics[0]).lines.length).toBeGreaterThan(0);
        expect(MONEY_LEFT).toBeGreaterThan(0);
    });
});

describe('対 CPU の負けた理由', () => {
    const tally = (over) => {
        const zero = () => Object.fromEntries(ARM_TYPES.map((t) => [t, 0]));
        return { killers: zero(), victims: Object.fromEntries(ARM_TYPES.map((t) => [t, zero()])), raids: zero(), ownRaiders: 1, ownRaids: 1, money: 0, counts: [1], ...over };
    };
    const tactic = { rules: [{ on: true }] };

    it('同じ数で言い切れないときは出さず、出すのは2文まで', () => {
        const even = tally({});
        even.killers.tank = even.killers.fighter = 5;
        expect(lossReason(even, tactic)).toEqual([]);
        const many = tally({ money: MONEY_LEFT, counts: [0] });
        many.killers.tank = 5;
        many.raids.bomber = 2;
        expect(lossReason(many, tactic)).toHaveLength(2);
        expect(lossReason(many, tactic)[0]).toContain('5体');
    });

    it('後手の席で負けた戦いは、後手の側から数える', () => {
        const tactics = [STAGES[0].tactic, normalizeTactic({ ...emptyTactic(), rules: [] })];
        const seed = STAGES[0].seeds[0];
        const result = observe({ seed, tactics }, undefined, 1);
        expect(result.winner).toBe(0);
        expect(result.ownRaiders).toBe(0);
        expect(lossReason(result, tactics[1]).join()).toContain('歩兵も爆撃機も出していない');
    });
});

describe('続けて突破できなかった回数', () => {
    it('相手ごとに数え、突破で 0 に戻る', () => {
        const counts = {};
        expect(countFailures(counts, 'decoy', false)).toBe(1);
        expect(countFailures(counts, 'wave', false)).toBe(1);
        expect(countFailures(counts, 'decoy', false)).toBe(2);
        expect(countFailures(counts, 'decoy', true)).toBe(0);
        expect(countFailures(counts, 'decoy', false)).toBe(1);
    });
});
