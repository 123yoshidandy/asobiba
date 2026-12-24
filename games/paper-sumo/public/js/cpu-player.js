/**
 * 紙ずもうの CPU。見るのは土俵の上の2人の位置と、自分のゆれだけ
 * 迷いは state.cpuRng で決める
 */

import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { nextRandom } from './random.js';
import { CENTER, BODY } from './game.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

// gap：たたく間隔の下限 / calm：ゆれがこれより小さくなるまで待つ / aim：ねらって向きを選ぶ割合 / slip：待たずにたたいてしまう割合
export const PROFILES = {
    easy: { gap: 70, calm: 0.6, aim: 0, slip: 0 },
    normal: { gap: 30, calm: 0.4, aim: 0.3, slip: 0.004 },
    strong: { gap: 14, calm: 0.15, aim: 0.95, slip: 0 }
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function random(state) {
    const r = nextRandom(state.cpuRng);
    state.cpuRng = r.state;
    return r.value;
}

// 相手を土俵の外へ向けて押すのにちょうどよい向き。自分が端にいるときは、横へ回りこむ
export function aimFor(state, seat) {
    const me = state.w[seat];
    const op = state.w[1 - seat];
    const front = Math.atan2(op.y - me.y, op.x - me.x);
    const turn = (angle) => Math.atan2(Math.sin(angle - front), Math.cos(angle - front));
    const edge = Math.hypot(me.x - CENTER.x, me.y - CENTER.y);
    const near = Math.hypot(op.x - me.x, op.y - me.y) < BODY * 2.6;
    if (edge > state.ring * 0.6) {
        // 土俵の中へ戻る向き
        const home = turn(Math.atan2(CENTER.y - me.y, CENTER.x - me.x));
        return clamp(Math.round(home / (Math.PI * 0.39) * 100), -100, 100);
    }
    const out = turn(Math.atan2(op.y - CENTER.y, op.x - CENTER.x));
    const k = near ? 0.5 : 0.2;
    return clamp(Math.round(clamp(out, -1.2, 1.2) * k / (Math.PI * 0.39) * 100), -100, 100);
}

// このたたきをするなら x、しないなら null
export function cpuTap(state, seat, level = state.level) {
    const p = PROFILES[level];
    const me = state.w[seat];
    if (me.cool > 0) return null;
    const slip = p.slip > 0 && random(state) < p.slip;
    if (!slip && (me.since < p.gap || me.wob > p.calm)) return null;
    // 少しのばらつきを入れて、毎回同じ拍にしない
    if (!slip && random(state) > 0.25) return null;
    const smart = random(state) < p.aim;
    return smart ? aimFor(state, seat) : Math.round((random(state) * 2 - 1) * 70);
}
