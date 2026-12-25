/**
 * 打席の勝負の CPU。投げるときは相手の打ち気を読まず、打つときは球の届く場所に、強さごとのずれを足す
 * 迷いは state.cpuRng（ルールの乱数とは別）で決める
 */

import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { nextRandom } from './random.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

// mix：速い・遅い・曲がる・落ちるの割合 / ball：ボール球の割合 / edge：ストライクをどれだけ端へ投げるか
// timing：打点のずれ（刻み） / place：場所のずれ / eye：ボール球を見送る割合
export const PROFILES = {
    easy: { mix: [55, 35, 5, 5], ball: 0.16, edge: 0.5, timing: 9, place: 0.55, eye: 0.25 },
    normal: { mix: [40, 26, 17, 17], ball: 0.24, edge: 0.75, timing: 5.4, place: 0.37, eye: 0.55 },
    strong: { mix: [34, 22, 22, 22], ball: 0.28, edge: 0.95, timing: 3.2, place: 0.23, eye: 0.82 }
};
const KINDS = ['fast', 'slow', 'curve', 'drop'];
const HARD = { fast: 1.15, slow: 0.95, curve: 1.25, drop: 1.25 };

function random(state) {
    const r = nextRandom(state.cpuRng);
    state.cpuRng = r.state;
    return r.value;
}
// 0 を中心にした、ばらつき 1 ほどの値
const spread = (state) => (random(state) + random(state) + random(state) - 1.5) * 2;

export function cpuPitch(state, level = state.level) {
    const p = PROFILES[level];
    let pick = random(state) * 100;
    let kind = KINDS.find((_, i) => (pick -= p.mix[i]) < 0) ?? 'fast';
    // つよいは、同じ球を続けない
    if (level === 'strong' && kind === state.recent.at(-1)) kind = KINDS[(KINDS.indexOf(kind) + 1) % KINDS.length];
    let x = (random(state) * 2 - 1) * p.edge;
    let y = (random(state) * 2 - 1) * p.edge;
    // 3ボールからは、ボール球を減らす（なくすと、四球が起きない）
    if (random(state) < p.ball * (state.balls < 3 ? 1 : 0.5)) {
        const out = 1.15 + random(state) * 0.25;
        if (random(state) < 0.5) x = x < 0 ? -out : out;
        else y = y < 0 ? -out : out;
    }
    return { kind, x, y };
}

// 投げられた球を、いつ・どこで振るか。null は見送り
export function cpuSwing(state, level = state.level) {
    const p = PROFILES[level];
    const { kind, x, y, T } = state.pitch;
    const outside = Math.max(Math.abs(x), Math.abs(y)) - 1;
    const look = random(state);
    if (outside > 0 && look < p.eye + outside) return null;
    // 同じ球が続くと合わせやすく、速さが変わると合わせにくい
    const before = state.recent.at(-1);
    let hard = HARD[kind] * (1 + 0.25 * Math.max(Math.abs(x), Math.abs(y)));
    if (before === kind) hard *= state.recent.at(-2) === kind ? 0.65 : 0.8;
    else if (before && (before === 'fast') !== (kind === 'fast')) hard *= 1.25;
    const lean = before && before !== kind ? (before === 'fast' ? -2 : kind === 'fast' ? 2 : 0) : 0;
    const t = Math.max(1, Math.round(T + spread(state) * p.timing * hard + lean));
    const clamp = (v) => Math.max(-1.5, Math.min(1.5, v));
    return { t, x: clamp(x + spread(state) * p.place * hard), y: clamp(y + spread(state) * p.place * hard) };
}
