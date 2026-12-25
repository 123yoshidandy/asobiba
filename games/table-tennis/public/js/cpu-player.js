/**
 * 卓球の CPU（ふだんは席1。オンラインで抜けた人の代わりは席0にも座る）。見るのは、打たれた球の動きと自分の位置だけ
 * 迷いは state.cpuRng（球の乱数とは別）で決める
 */

import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { nextRandom } from './random.js';
import { endX, RULES, teamOf, turnSeat } from './game.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

// speed：横に動く速さ / react：動き出すまでの刻み / miss：打ちそこねる割合 / timing：打点のずれ / power：強さの幅
// read：来た球の回転に合わせる割合 / wide：左右を振る大きさ / cut：下回転を混ぜる割合
export const PROFILES = {
    easy: { speed: 0.012, react: 22, miss: 0.2, timing: 0.9, power: [5, 45], read: 0, wide: 0.25, cut: 0.1 },
    normal: { speed: 0.026, react: 10, miss: 0.07, timing: 0.55, power: [20, 70], read: 0.6, wide: 0.55, cut: 0.25 },
    strong: { speed: 0.042, react: 4, miss: 0.025, timing: 0.25, power: [35, 85], read: 1, wide: 0.85, cut: 0.35 }
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function random(state) {
    const r = nextRandom(state.cpuRng);
    state.cpuRng = r.state;
    return r.value;
}

// その席の CPU の強さ。cpu：強さの比べで、台の難しさと別の強さにするとき。ダブルスの相棒（席2）はいつも「ふつう」
export const levelOf = (state, seat) => (state.doubles && seat === 2 ? 'normal' : state.cpu ?? state.level);

// ダブルスで打たないときの立ち位置。サーブする番なら自分の組の右半分、ほかは席ごとの側へよける
function homeOf(state, seat) {
    if (state.sub === 'serve' && turnSeat(state) === seat) return teamOf(seat) === 0 ? 0.45 : -0.45;
    return seat === 3 ? 0.45 : -0.45;
}

export function cpuMove(state, seat = 1) {
    const p = PROFILES[levelOf(state, seat)];
    const f = state.flight;
    const coming = state.sub === 'rally' && f && f.hitter !== teamOf(seat) && f.t >= p.react && (!state.doubles || turnSeat(state) === seat);
    const to = coming ? endX(f) : state.doubles ? homeOf(state, seat) : 0;
    state.racket[seat] += clamp(to - state.racket[seat], -p.speed, p.speed);
}

const nextAfter = (state) => turnSeat({ ...state, hits: state.hits + 1 });

// この球（またはサーブ）をどう打つかを、打たれた時に決める
export function cpuPlan(state, level, seat = 1) {
    level ??= levelOf(state, seat);
    const p = PROFILES[level];
    const f = state.flight;
    const spinIn = f ? f.spin : 0;
    const cut = random(state) < p.cut;
    // 回転を読むと、長さがちょうどよくなる強さを選ぶ（前回転は弱く、下回転は強く）
    const fit = (0.68 - spinIn * RULES[state.level].spin * 0.34 - (cut ? 0.34 : 0.46)) / (cut ? 0.36 : 0.4) * 100;
    const free = p.power[0] + random(state) * (p.power[1] - p.power[0]);
    const power = Math.round(clamp(free + (fit - free) * (f ? p.read : 0), 0, 100));
    // つよいほど、相手のラケットから遠いほうへ打つ
    // ダブルスは、次に受ける人（いま打つ順の次の席）
    const rival = state.doubles ? nextAfter(state) : 1 - seat;
    const away = state.racket[rival] > 0 ? -1 : 1;
    const aim = Math.round(clamp((random(state) * 2 - 1) * (1 - p.wide) + away * p.wide * random(state), -1, 1) * 100);
    const window = RULES[state.level].window;
    const offset = Math.round((random(state) * 2 - 1) * p.timing * window);
    // 速い球・強い回転ほど打ちそこねる
    const hard = f ? Math.max(0, (60 - f.tb) / 60) + Math.abs(spinIn) * 0.25 : 0;
    const miss = random(state) < p.miss * (1 + hard * 3);
    return { miss: Boolean(f) && miss, offset, delay: 20 + Math.floor(random(state) * 40), stroke: { aim, power, cut } };
}
