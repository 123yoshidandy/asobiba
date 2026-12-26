/**
 * 兵器の強化で「倒すのに要る発数」がどう変わるか（DOM は使わない）
 * 対戦（battle.js）は、1発が必ず1体に当たり、相手の体力から攻撃の値を引く。だから発数は「体力 ÷ 攻撃」の切り上げ
 * 相手の強化（foeBoost）を渡せば、その強化込みで数える。渡さなければ、強化していないものとする。陣地への攻撃は、攻撃を強化しても変わらない
 */

import { ARMS, ARM_TYPES, canHit } from './arms.js';
import { BOOST_MAX_LEVEL, boostedValue, boostStats, specOf } from './boost.js';

export const HIT_STATS = ['life', 'attack']; // 発数に関わる項目

export const hitsToKill = (life, attack) => Math.ceil(life / attack);

// type の stat を level 段にしたとき、発数が変わる相手 [{ type, before, after }]
// 攻撃は type が撃てる相手ごと、体力は type を撃てる兵器ごと
export function hitChanges(type, stat, level, foeBoost) {
    if (!HIT_STATS.includes(stat) || !boostStats(type).includes(stat) || !level) return [];
    const mine = ARMS[type];
    const value = boostedValue(type, stat, level);
    return ARM_TYPES.flatMap((other) => {
        const foe = specOf(other, foeBoost);
        if (stat === 'attack' ? !canHit(mine, foe) : !canHit(foe, mine)) return [];
        const before = stat === 'attack' ? hitsToKill(foe.life, mine.attack) : hitsToKill(mine.life, foe.attack);
        const after = stat === 'attack' ? hitsToKill(foe.life, value) : hitsToKill(value, foe.attack);
        return before === after ? [] : [{ type: other, before, after }];
    });
}

// 今の段より上で、発数の結果が初めて変わる段。なければ null
export function nextHitLevel(type, stat, level, foeBoost) {
    const now = JSON.stringify(hitChanges(type, stat, level, foeBoost));
    for (let next = level + 1; next <= BOOST_MAX_LEVEL; next++) {
        if (JSON.stringify(hitChanges(type, stat, next, foeBoost)) !== now) return next;
    }
    return null;
}
