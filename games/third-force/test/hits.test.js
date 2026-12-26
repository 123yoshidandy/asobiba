import { describe, it, expect } from 'vitest';
import { hitsToKill, hitChanges, nextHitLevel, HIT_STATS } from '../public/js/hits.js';
import { ARMS, ARM_TYPES, canHit } from '../public/js/arms.js';
import { boostStats, specOf, BOOST_MAX_LEVEL } from '../public/js/boost.js';
import { createBattle, step } from '../public/js/battle.js';

// 撃つ側と撃たれる側を1体ずつ出して、実際の対戦の計算で、倒すまでの発数を数える
function shotsInBattle(shooter, target, attack, life) {
    const one = (type, boost) => {
        let done = false;
        const tactic = () => {
            const spawns = done ? [] : [[50, type]];
            done = true;
            return { spawns, orders: [] };
        };
        tactic.boost = boost;
        return tactic;
    };
    const battle = createBattle({ seed: 1, tactics: [one(shooter, attack ? { [shooter]: { attack } } : undefined), one(target, life ? { [target]: { life } } : undefined)] });
    for (const s of battle.sides) s.money = 1e9;
    step(battle);
    const [a] = battle.sides[0].arms;
    const [b] = battle.sides[1].arms;
    a.bullets = 99;
    b.bullets = 0; // 撃ち返さない
    for (let i = 0; i < 2000 && battle.sides[1].arms.includes(b); i++) {
        a.x = 100; a.y = 50; b.x = 101; b.y = 50; // 射程の中に置き続ける
        step(battle);
    }
    return 99 - a.bullets;
}

describe('倒すのに要る発数', () => {
    it('実際の対戦の発数と合う', () => {
        for (const shooter of ARM_TYPES) {
            for (const target of ARM_TYPES.filter((t) => canHit(ARMS[shooter], ARMS[t]))) {
                const attacks = boostStats(shooter).includes('attack') ? [0, 1, 3] : [0];
                const lives = boostStats(target).includes('life') ? [0, 2, 3] : [0];
                for (const attack of attacks) {
                    for (const life of lives) {
                        const expected = hitsToKill(specOf(target, { [target]: { life } }).life, specOf(shooter, { [shooter]: { attack } }).attack);
                        expect(shotsInBattle(shooter, target, attack, life)).toBe(expected);
                    }
                }
            }
        }
    });

    it('変わる相手だけを返す。発数に関係ない項目と 0 段は、何も返さない', () => {
        expect(hitChanges('infantry', 'attack', 3)).toContainEqual({ type: 'tank', before: 4, after: 3 });
        for (const type of ['missile', 'attacker', 'fighter']) {
            expect(hitChanges(type, 'attack', BOOST_MAX_LEVEL)).toEqual([]);
            expect(nextHitLevel(type, 'attack', 0)).toBe(null);
        }
        for (const stat of ['speed', 'range', 'bullets']) expect(hitChanges('tank', stat, 3)).toEqual([]);
        expect(hitChanges('tank', 'life', 0)).toEqual([]);
    });

    it('次に結果が変わる段を返す', () => {
        for (const type of ARM_TYPES) {
            for (const stat of HIT_STATS) {
                for (let level = 0; level < BOOST_MAX_LEVEL; level++) {
                    const next = nextHitLevel(type, stat, level);
                    if (next === null) continue;
                    expect(next).toBeGreaterThan(level);
                    expect(hitChanges(type, stat, next)).not.toEqual(hitChanges(type, stat, level));
                }
            }
        }
    });
});
