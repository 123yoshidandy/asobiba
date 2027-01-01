import { describe, it, expect } from 'vitest';
import { createCommandBattle, orderSpawn, normalizeManual, spendable } from '../public/js/command.js';
import { step, advanceTo, hashBattle } from '../public/js/battle.js';
import { observe, summarize } from '../public/js/report.js';
import { ARMS, costOf } from '../public/js/arms.js';
import { defaultArms, normalizeTactic } from '../public/js/rules.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';

const tactics = [BUILTIN.sample, BUILTIN.random];
const make = (manual, seed = 7) => createCommandBattle({ seed, tactics, manual });
const finish = (battle) => advanceTo(battle, Infinity);

// 0.7秒（ゆっくりで 21 tick）ごとに、いちばん近い敵に効く兵種をその高さに出すだけの人まね
const COUNTER = { infantry: 'cannon', tank: 'attacker', rocket: 'tank', missile: 'tank', cannon: 'rocket', attacker: 'missile', fighter: 'missile', bomber: 'missile' };
function play(seed, { help = false, foe = BUILTIN.random } = {}) {
    const manual = { help, inputs: [] };
    const battle = createCommandBattle({ seed, tactics: [BUILTIN.sample, foe], manual });
    while (!battle.over) {
        if (battle.time % 21 === 0) {
            const enemy = [...battle.sides[1].arms].sort((a, b) => a.x - b.x)[0];
            orderSpawn(battle, manual, enemy ? COUNTER[enemy.type] : 'infantry', enemy ? Math.round(enemy.y) : (seed * 37 + battle.time) % 101);
        }
        step(battle);
    }
    return { battle, manual };
}

describe('指揮の対戦', () => {
    it('手を出さなければ、こちらは何も出撃しない', () => {
        const battle = finish(make({ help: false, inputs: [] }));
        expect(battle.sides[0].stats.spawned).toBe(0);
        expect(battle.sides[1].stats.spawned).toBeGreaterThan(0);
    });

    it('端より後ろへ下がった味方は、出口をふさがない', () => {
        const arms = defaultArms();
        arms.infantry = { advance: 'home', keepFrom: 'ground', keepDist: 80, retreat: { empty: false, noTarget: false, lowLife: 0 } };
        const own = normalizeTactic({ name: 'me', arms, rules: [{ when: [], act: { k: 'save' } }] });
        const foe = normalizeTactic({ name: 'foe', rules: [{ when: [], act: { k: 'spawn', unit: 'infantry', at: 'middle' } }] });
        const manual = { help: false, inputs: [] };
        const battle = createCommandBattle({ seed: 1, tactics: [own, foe], manual });
        orderSpawn(battle, manual, 'infantry', 50);
        advanceTo(battle, 405);
        expect(battle.sides[0].arms[0].x).toBeLessThan(-5);
        expect(orderSpawn(battle, manual, 'infantry', Math.round(battle.sides[0].arms[0].y))).toEqual({ ok: true });
        advanceTo(battle, 409);
        expect(battle.sides[0].stats.spawned).toBe(2);
        expect(battle.dropped).toBeUndefined();
    });

    it('手伝いを入れると、出撃ルールが動く', () => {
        expect(finish(make({ help: true, inputs: [] })).sides[0].stats.spawned).toBeGreaterThan(0);
    });

    it('出撃は偶数の tick に記録し、お金が足りない・ふさがっているときは断る', () => {
        const manual = { help: false, inputs: [] };
        const battle = make(manual);
        step(battle);
        expect(orderSpawn(battle, manual, 'infantry', 50)).toEqual({ ok: true });
        expect(manual.inputs).toEqual([{ t: 2, type: 'infantry', y: 50 }]);
        expect(orderSpawn(battle, manual, 'infantry', 52).ok).toBe(false);
        expect(orderSpawn(battle, manual, 'bomber', 10).ok).toBe(false);
        expect(manual.inputs).toHaveLength(1);
        advanceTo(battle, 4);
        expect(battle.sides[0].arms.map((a) => [a.type, a.y])).toEqual([['infantry', 50]]);
    });

    it.each([false, true])('同じシードと同じ記録なら同じ対戦になり、途中からも戻れる（手伝い %s）', (help) => {
        const { battle, manual } = play(5, { help, foe: BUILTIN.sample });
        expect(manual.inputs.length).toBeGreaterThan(0);
        const saved = normalizeManual(JSON.parse(JSON.stringify(manual)));
        const options = { seed: 5, tactics: [BUILTIN.sample, BUILTIN.sample], manual: saved };
        const again = createCommandBattle(options);
        advanceTo(again, 601);
        expect(hashBattle(finish(again))).toBe(hashBattle(battle));
        const tally = observe(options, createCommandBattle(options));
        expect(Object.values(tally.ownSpawns).reduce((a, b) => a + b, 0)).toBe(battle.sides[0].stats.spawned);
        expect(() => summarize([tally], { rules: [] }, { manual: true })).not.toThrow();
    });

    it('人まねでも、やさしいには勝ち越せる', () => {
        const wins = [1, 2, 3, 4, 5].filter((seed) => play(seed).battle.winner === 0).length;
        expect(wins).toBeGreaterThanOrEqual(3);
    });

    it('壊れた記録は読まない', () => {
        for (const inputs of [null, [{ t: -1, type: 'tank', y: 0 }], [{ t: 0, type: 'x', y: 0 }], [{ t: 0, type: 'tank', y: 101 }],
            [{ t: 4, type: 'tank', y: 0 }, { t: 2, type: 'tank', y: 0 }]]) {
            expect(() => normalizeManual({ inputs })).toThrow();
        }
    });
});

describe('出撃に使えるお金', () => {
    it('頼んでまだ出ていない分を引く', () => {
        const battle = { time: 4, sides: [{ money: 3000 }] };
        const manual = { inputs: [{ t: 2, type: 'tank', y: 10 }, { t: 4, type: 'infantry', y: 50 }] };
        expect(spendable(battle, manual)).toBe(3000 - ARMS.infantry.cost);
        expect(costOf(manual.inputs)).toBe(ARMS.tank.cost + ARMS.infantry.cost);
    });
});

describe('出口がふさがって出せなかった出撃', () => {
    it('お金は減らず、知らせるための控えが残る', () => {
        const manual = { help: false, inputs: [{ t: 0, type: 'infantry', y: 50 }, { t: 2, type: 'infantry', y: 50 }] };
        const battle = make(manual);
        advanceTo(battle, 3);
        expect(battle.sides[0].stats.spawned).toBe(1);
        expect(battle.sides[0].money).toBe(1000 - ARMS.infantry.cost + 50);
        expect(battle.dropped).toEqual([{ t: 2, type: 'infantry' }]);
    });
});
