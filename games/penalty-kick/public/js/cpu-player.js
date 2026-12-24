/**
 * PK戦の CPU。手がかりは、これまでに蹴り終わった分（kicks）だけで、相手が今えらんだコースは渡されない
 *   role：'kick'（CPU が蹴る） / 'keep'（CPU が守る）
 */

import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const ZONES = 6;
// 枠を外す割合（上の隅・上の真ん中・上の隅・下の隅・下の真ん中・下の隅）
export const MISS = [0.14, 0.1, 0.14, 0.04, 0, 0.04];
export function saveChance(kick, dive) {
    if (kick === dive) return kick < 3 ? 0.75 : 0.92;
    return kick % 3 === dive % 3 ? 0.2 : 0;
}
export const goalChance = (kick, dive) => (1 - MISS[kick]) * (1 - saveChance(kick, dive));

const all = [0, 1, 2, 3, 4, 5];
const normalize = (w) => { const sum = w.reduce((a, b) => a + b, 0); return w.map(v => v / sum); };

// 読み合いの釣り合いの取れた選び方（交互に最善手を重ねて求める。毎回同じ値になる）
function balance() {
    const kick = Array(ZONES).fill(0);
    const dive = Array(ZONES).fill(0);
    let k = 3;
    let d = 3;
    for (let i = 0; i < 4000; i++) {
        kick[k]++;
        dive[d]++;
        const kv = all.map(a => all.reduce((s, b) => s + dive[b] * goalChance(a, b), 0));
        const dv = all.map(b => all.reduce((s, a) => s + kick[a] * goalChance(a, b), 0));
        k = kv.indexOf(Math.max(...kv));
        d = dv.indexOf(Math.min(...dv));
    }
    return { kick: normalize(kick), keep: normalize(dive) };
}
export const BALANCED = balance();

// 人がよく選ぶ偏り（下の隅が多い）。ふつうの CPU の癖であり、つよい CPU の読みの出だしにも使う
const HABIT = [0.1, 0.04, 0.1, 0.34, 0.08, 0.34];
// やさしい CPU の癖（左下にかたよる）
const EASY = [0.04, 0.02, 0.04, 0.66, 0.08, 0.16];

function draw(weights, random) {
    let r = random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < weights.length; i++) {
        r -= weights[i];
        if (r <= 0) return i;
    }
    return weights.length - 1;
}

// 相手の次の一手の見込み：よくある偏り（強さ 3 本分）＋これまでの選び方（新しいほど重い）
export function predict(history) {
    const w = HABIT.map(v => v * 3);
    history.forEach((z, i) => { w[z] += 0.5 + (i + 1) / history.length; });
    const last = history.at(-1);
    if (last !== undefined) w[last] += 0.4;
    return normalize(w);
}

// kicks：{ by: 'you'|'cpu', kick, dive } の並び（どちらの側から見た history かは self で決める）
export function choose(kicks, role, level, random, self = 'cpu') {
    const mine = kicks.filter(k => (role === 'kick' ? k.by === self : k.by !== self)).map(k => (role === 'kick' ? k.kick : k.dive));
    const theirs = kicks.filter(k => (role === 'kick' ? k.by === self : k.by !== self)).map(k => (role === 'kick' ? k.dive : k.kick));
    const lv = normalizeLevel(level);
    if (lv === 'easy') {
        // 前と同じコースを繰り返しがち
        if (mine.length && random() < 0.5) return mine.at(-1);
        return draw(EASY, random);
    }
    if (lv === 'normal') {
        // ときどき、相手のいちばん多い選び方を当てにする（守りはそこへ飛び、蹴りはそこを避ける）
        if (theirs.length && random() < 0.35) {
            const often = all.reduce((a, b) => (theirs.filter(z => z === b).length > theirs.filter(z => z === a).length ? b : a));
            return draw(role === 'keep' ? all.map(z => (z === often ? 1 : 0)) : HABIT.map((v, z) => (z % 3 === often % 3 ? 0 : v)), random);
        }
        return draw(HABIT, random);
    }
    const q = predict(theirs);
    const value = all.map(a => all.reduce((s, b) => s + q[b] * (role === 'kick' ? goalChance(a, b) : 1 - goalChance(b, a)), 0));
    const top = Math.max(...value);
    // 見込みのよい手ほど選ぶ。釣り合いの選び方も混ぜて、読み返されないようにする
    const soft = normalize(value.map(v => Math.exp((v - top) * 25)));
    return draw(all.map(a => soft[a] * 0.8 + BALANCED[role][a] * 0.2), random);
}
