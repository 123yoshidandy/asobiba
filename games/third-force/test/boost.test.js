import { describe, it, expect } from 'vitest';
import { BOOST_TOTAL, boostStats, normalizeBoost, specOf, withoutBoost } from '../public/js/boost.js';
import { ARMS, ARM_TYPES } from '../public/js/arms.js';
import { normalizeTactic } from '../public/js/rules.js';
import { encodeTactic, decodeTactic, encodeRecord, decodeRecord } from '../public/js/codec.js';
import { runBattle, hashBattle, createBattle, step } from '../public/js/battle.js';
import { createCommandBattle } from '../public/js/command.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';
import { STAGES, BASE_COUNT } from '../public/js/stages.js';

const boosted = normalizeTactic({ ...BUILTIN.sample, boost: { tank: { life: 3, attack: 1 }, infantry: { speed: 2 } } });
const formatOf = (code) => Buffer.from(code, 'base64url')[0];

describe('兵器の強化', () => {
    it('点を振っていない戦術は、前の版と同じ形・同じ共有コード', () => {
        for (const boost of [undefined, null, {}, { tank: { life: 0 } }]) {
            const tactic = normalizeTactic({ ...BUILTIN.sample, boost });
            expect('boost' in tactic).toBe(false);
            expect(encodeTactic(tactic)).toBe(encodeTactic(BUILTIN.sample));
        }
        expect(formatOf(encodeTactic(BUILTIN.sample))).toBe(1);
        for (const type of ARM_TYPES) expect(specOf(type, undefined)).toBe(ARMS[type]);
        for (const stage of STAGES.slice(0, BASE_COUNT)) expect('boost' in stage.tactic).toBe(false);
    });

    it('合計・段階・振れない項目を超えると読まない', () => {
        for (const boost of [{ tank: { life: 4 } }, { tank: { life: 3, attack: 3, range: 1 } }, { bomber: { life: 1 } },
            { fighter: { range: 1 } }, { tank: { cost: 1 } }, { nothing: {} }, { tank: 3 }, 3]) {
            expect(() => normalizeBoost(boost)).toThrow();
        }
        expect(BOOST_TOTAL).toBe(6);
        expect(boostStats('bomber')).toEqual(['speed']);
    });

    it('強化した戦術は、共有コードと対戦の記録で往復する', () => {
        expect(formatOf(encodeTactic(boosted))).toBe(2);
        expect(decodeTactic(encodeTactic(boosted))).toEqual(boosted);
        const record = decodeRecord(encodeRecord({ seed: 3, tactics: [boosted, BUILTIN.offense] }));
        expect(record.tactics).toEqual([boosted, BUILTIN.offense]);
        expect(withoutBoost(boosted)).toEqual(BUILTIN.sample);
    });

    it('出撃する兵器の値が変わる（指揮でも）。相手は変わらない', () => {
        const manual = { help: false, inputs: [{ t: 0, type: 'tank', y: 50 }] };
        const command = createCommandBattle({ seed: 1, tactics: [boosted, boosted], manual });
        step(command);
        expect(command.sides[0].arms[0].maxLife).toBe(520);
        const battle = createBattle({ seed: 1, tactics: [boosted, BUILTIN.sample] });
        while (battle.sides[1].arms.length === 0 || battle.sides[0].arms.length === 0) step(battle);
        for (const arm of battle.sides[1].arms) expect(arm.maxLife).toBe(ARMS[arm.type].life);
        expect(hashBattle(runBattle({ seed: 2, tactics: [boosted, BUILTIN.offense] })))
            .toBe(hashBattle(runBattle({ seed: 2, tactics: [boosted, BUILTIN.offense] })));
    });
});
