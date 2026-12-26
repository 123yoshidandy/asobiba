import { describe, it, expect } from 'vitest';
import { lineNotices, blockedMembers, freeHeight } from '../public/js/notices.js';
import { emptyTactic, normalizeTactic, TIME_MAX, TIME_PICK_MAX, TIME_STEP } from '../public/js/rules.js';
import { MAX_TICKS, TICKS_PER_SECOND, OVERLAP } from '../public/js/arms.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';
import { STAGES } from '../public/js/stages.js';
import { LESSONS } from '../public/js/lessons.js';
import { decodeTactic } from '../public/js/codec.js';
import { SOLUTIONS } from './stage-solutions.js';
import { CHALLENGE_SOLUTIONS } from './challenge-solutions.js';

const rule = (when, act = { k: 'spawn', unit: 'tank', at: 'random' }, on = true) => ({ on, when, act, wait: 0 });
const of = (rules) => lineNotices(normalizeTactic({ ...emptyTactic(), rules }));
const threat = (cls) => ({ k: 'threat', cls, dist: 50, unless: [] });
const near = (cls, has = true) => ({ k: 'near', cls, has });
const save = { k: 'save' };
const always = { k: 'always' };

describe('動かない行の知らせ', () => {
    it('「対象の高さの敵」は、「脅威」より後でないと動かない', () => {
        expect(of([rule([near('tank'), threat('ground')])])[0]).toEqual(['「脅威」を先に置くと動きます']);
        expect(of([rule([near('tank')])])[0]).toEqual(['「脅威」の条件がないので動きません']);
        expect(of([rule([threat('ground'), near('antiAir')])])[0]).toEqual([]);
        expect(of([rule([threat('infantry'), near('antiGround', false)])])[0]).toHaveLength(1);
        expect(of([rule([threat('infantry'), near('antiAir', false)])])[0]).toEqual([]);
    });

    it('「いつでも → ためる」より下は動かない。出撃の行の下や、切った行は別', () => {
        expect(of([rule([always], save), rule([always]), rule([always], save, false)]).map((n) => n.length)).toEqual([0, 1, 0]);
        expect(of([rule([always]), rule([always], save)]).map((n) => n.length)).toEqual([0, 0]);
    });

    it('届かない時間・体力・お金と、同時に成り立たない2つの条件', () => {
        const dead = (when, act) => of([rule(when, act)])[0].length;
        expect(dead([{ k: 'time', op: 'ge', n: 85 }])).toBe(1);
        expect(dead([{ k: 'time', op: 'ge', n: TIME_PICK_MAX }])).toBe(0);
        expect(dead([{ k: 'time', op: 'lt', n: TIME_MAX }])).toBe(1);
        expect(dead([{ k: 'life', who: 'own', op: 'le', n: 0 }])).toBe(1);
        expect(dead([{ k: 'money', op: 'lt', n: 1000 }])).toBe(1);
        expect(dead([{ k: 'money', op: 'lt', n: 1000 }], save)).toBe(0);
        expect(dead([{ k: 'money', op: 'ge', n: 5000 }, { k: 'money', op: 'lt', n: 5000 }])).toBe(1);
        expect(dead([{ k: 'time', op: 'ge', n: 20 }, { k: 'time', op: 'lt', n: 40 }])).toBe(0);
    });

    it('選べる時間の上限は、対戦の中に届く。前の 85・90 は読める', () => {
        const last = (MAX_TICKS - 2) / TICKS_PER_SECOND;
        expect(TIME_PICK_MAX).toBeLessThanOrEqual(last);
        expect(TIME_PICK_MAX + TIME_STEP).toBeGreaterThan(last);
        expect(of([rule([{ k: 'time', op: 'ge', n: 90 }])])[0]).toHaveLength(1);
    });

    it('組み込み・勝ち抜き・手ほどき・解の例に、動かないという知らせは出ない', () => {
        const tactics = [...Object.values(BUILTIN), ...STAGES.map((s) => s.tactic), ...LESSONS.flatMap((l) => [l.start, l.foe, l.solution]),
            ...[...Object.values(SOLUTIONS), ...Object.values(CHALLENGE_SOLUTIONS)].map(decodeTactic)];
        for (const tactic of tactics) {
            // 「脅威」なしの「対象の高さ」は、中に出るだけで動く
            expect(lineNotices(tactic).flat().filter((t) => !t.includes('中の高さに出ます'))).toEqual([]);
        }
        for (const tactic of [...Object.values(BUILTIN), ...STAGES.map((s) => s.tactic)]) {
            expect(tactic.formations.flatMap(blockedMembers).some(Boolean)).toBe(false);
        }
    });
});

describe('編成の高さ', () => {
    const at = (...ys) => ys.map((y) => ({ type: 'infantry', y }));

    it('先の兵器と近いものを出す', () => {
        expect(blockedMembers(at(40, 45, 46, 100, 100))).toEqual([false, true, false, false, true]);
    });

    it('足すときは、空いている高さを選ぶ', () => {
        expect(freeHeight(at(40, 60))).toBe(70);
        expect(freeHeight(at(90, 100))).toBe(0);
        let formation = at(100);
        while (formation.length < 8) formation = [...formation, ...at(freeHeight(formation))];
        expect(blockedMembers(formation).some(Boolean)).toBe(false);
        expect(freeHeight(at(...Array.from({ length: 11 }, (_, i) => i * 10)))).toBe(null);
        expect(OVERLAP).toBe(5);
    });
});
