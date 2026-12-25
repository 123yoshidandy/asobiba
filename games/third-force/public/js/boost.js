/**
 * 兵器の強化：戦術ごとに、限られた点を兵種ごとの項目に割り振る
 * 戦術の boost は { 兵種: { 項目: 段階 } }。点を振っていない戦術は boost を持たない（前の版と同じ形・同じ対戦）
 */

import { ARMS, ARM_TYPES } from './arms.js';

export const BOOST_STATS = ['life', 'attack', 'range', 'speed', 'bullets']; // 並びは共有コードの番号（足すときは後ろに）
export const BOOST_NAMES = { life: '体力', attack: '攻撃', range: '射程', speed: '速さ', bullets: '弾' };
export const BOOST_MAX_LEVEL = 3;
export const BOOST_TOTAL = 6;
// 1段階で増える割合
export const BOOST_STEP = { life: 0.1, attack: 0.2, range: 0.05, speed: 0.1, bullets: 0.5 };

// 振れない項目。爆撃機は撃てない。爆撃機の体力と戦闘機の射程は、少し伸ばすだけで勝ち負けがひっくり返るので振れない
// 陣地への攻撃は、攻撃を強化しても変わらない
const LOCKED = { fighter: ['range'], bomber: ['life', 'attack', 'range', 'bullets'] };
const SLOW_STEP = { bomber: { speed: 0.05 } }; // 爆撃機は速さも効きすぎるので、半分ずつ
export const boostStats = (type) => BOOST_STATS.filter((stat) => !LOCKED[type]?.includes(stat));

export const boostUsed = (boost) => Object.values(boost ?? {}).reduce((sum, stats) => sum + Object.values(stats).reduce((a, b) => a + b, 0), 0);

export const boostedValue = (type, stat, level) => {
    const value = ARMS[type][stat] * (1 + (SLOW_STEP[type]?.[stat] ?? BOOST_STEP[stat]) * level);
    return stat === 'speed' ? Math.round(value * 100) / 100 : Math.round(value);
};

// 出撃する兵器の値。強化がなければ、表の値そのもの
export function specOf(type, boost) {
    const levels = boost?.[type];
    if (!levels) return ARMS[type];
    const spec = { ...ARMS[type] };
    for (const stat of boostStats(type)) if (levels[stat]) spec[stat] = boostedValue(type, stat, levels[stat]);
    return spec;
}

// 確かめて、並びをそろえる。何も振っていなければ null。おかしければ例外
export function normalizeBoost(input) {
    if (input === undefined || input === null) return null;
    const fail = () => { throw new Error('兵器の強化が正しくありません'); };
    const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
    if (!isObject(input) || Object.keys(input).some((type) => !ARM_TYPES.includes(type))) fail();
    const out = {};
    for (const type of ARM_TYPES) {
        const levels = input[type];
        if (levels === undefined) continue;
        if (!isObject(levels) || Object.keys(levels).some((stat) => !boostStats(type).includes(stat))) fail();
        for (const stat of BOOST_STATS) {
            const level = levels[stat] ?? 0;
            if (!Number.isInteger(level) || level < 0 || level > BOOST_MAX_LEVEL) fail();
            if (level > 0) (out[type] ??= {})[stat] = level;
        }
    }
    const used = boostUsed(out);
    if (used > BOOST_TOTAL) fail();
    return used > 0 ? out : null;
}

// 強化を外した戦術（オンラインは強化なし）
export function withoutBoost(tactic) {
    const { boost, ...rest } = tactic;
    return rest;
}
