/**
 * ダメージ計算（簡易版）
 * ダメージ = 技の威力 × (攻撃 ÷ 防御) × 係数 × タイプ相性 × 乱数(0.85〜1.0)
 * 係数は版1が 0.4（K1）。版2からは 0.27（K2）で、タイプ一致は 1.5倍、やけどの物理技は半分、能力の段階もかける
 * 物理技は こうげき÷ぼうぎょ、特殊技は とくこう÷とくぼう を使う。本家に寄せるときは、この関数だけを差し替える
 */

import { MOVES, STAB, GRASS_ACC, EFFECTS, effectiveness } from './data.js';

export const ROLL_MIN = 0.85;
export const ROLL_MAX = 1;
// 実際に出る乱数の一番大きい値（乱数は 1 未満で、刻みは 1/2^32）。見込みの上限に使う
export const ROLL_TOP = ROLL_MIN + (1 - 2 ** -32) * (ROLL_MAX - ROLL_MIN);
const AVERAGE_ROLL = (ROLL_MIN + ROLL_MAX) / 2;

export const K1 = 0.4;
export const K2 = 0.27; // 版2は、タイプ一致（1.5倍）と技が4つになるぶん、係数を下げる

// 能力の段階（-6〜+6）の倍率
export const stageRate = (n = 0) => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));

// attacker・defender は { stats, types }（版2は stages・status も）。roll は 0.85〜1.0。当たれば最低1（相性が0倍か、補助の技なら0）
export function calcDamage(attacker, defender, moveId, roll, ver = 1) {
    const move = MOVES[moveId];
    const eff = effectiveness(move.type, defender.types);
    if (eff === 0 || move.cat === 'st') return { damage: 0, eff };
    const physical = move.cat === 'p';
    let [a, d] = physical ? [attacker.stats.atk, defender.stats.def] : [attacker.stats.spa, defender.stats.spd];
    let rate = K1;
    if (ver >= 2) {
        a *= stageRate(attacker.stages?.[physical ? 'atk' : 'spa']);
        d *= stageRate(defender.stages?.[physical ? 'def' : 'spd']);
        rate = K2 * (attacker.types.includes(move.type) ? STAB : 1) * (physical && attacker.status === 'brn' ? 0.5 : 1);
    }
    const damage = Math.max(1, Math.floor(move.power * (a / d) * rate * eff * roll));
    return { damage, eff };
}

// 命中率（%）。cover は相手が草むらにいるとき
export function accuracy(moveId, ver = 1, cover = false) {
    if (ver >= 2 && EFFECTS[moveId]?.sure) return 100;
    return MOVES[moveId].acc * (ver >= 2 && cover ? GRASS_ACC : 1);
}

// 期待値（乱数の平均と命中率をかけたもの。CPU と戦術ルールの比較に使う）
export function expectedDamage(attacker, defender, moveId, ver = 1, cover = false) {
    return calcDamage(attacker, defender, moveId, AVERAGE_ROLL, ver).damage * accuracy(moveId, ver, cover) / 100;
}
