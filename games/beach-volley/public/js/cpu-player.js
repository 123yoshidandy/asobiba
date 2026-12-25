/**
 * ビーチバレーの CPU（DOM に触れない）。見るのは、画面に見えるボールと選手の位置・速さだけ
 * 迷いは state.cpuRng（シードから作る乱数）で決め、先読みは決まった回数で打ち切る
 */

import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { nextRandom } from './random.js';
import {
    moveBall, bounds, forward, sideOf, clamp,
    GROUND, NET, NET_TOP, LINE_RIGHT, BALL_R, BODY, REACH
} from './game.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

// speed：動く速さ / react：相手が打ってから動き出すまでの刻み / error：立つ位置のずれ / attack：跳んで打つ割合
// aim：相手のいない所をねらう割合 / blunder：見当違いの所へ行く割合 / send：高い球を早めに返す割合
export const PROFILES = {
    easy: { speed: 0.6, react: 34, error: 30, attack: 0, aim: 0, blunder: 0.3 },
    normal: { speed: 0.82, react: 18, error: 15, attack: 0.3, aim: 0.25, blunder: 0.07 },
    strong: { speed: 1, react: 7, error: 8, attack: 0.85, aim: 0.9, blunder: 0.025 }
};

const LOOK = 200;       // 先読みする刻みの上限

function random(state) {
    const r = nextRandom(state.cpuRng);
    state.cpuRng = r.state;
    return r.value;
}

/** ボールの先の道すじ（[{ x, y, vy }]。地面に着くまで） */
export function predict(ball) {
    const b = { ...ball };
    const path = [];
    for (let i = 0; i < LOOK; i++) {
        moveBall(b);
        path.push({ x: b.x, y: b.y, vy: b.vy });
        if (b.y >= GROUND - BALL_R) break;
    }
    return path;
}

// 自分の側で、高さ y まで落ちてくる最初の所
const fallAt = (path, seat, y) => path.findIndex(p => sideOf(p.x) === seat && p.vy > 0 && p.y >= y);

// 打たれるたびに、次の動き方を決め直す
function newPlan(state, seat) {
    const p = PROFILES[state.level];
    const foe = state.players[1 - seat];
    const depth = Math.abs(foe.x - NET) / (LINE_RIGHT - NET);
    const smart = random(state) < p.aim;
    // ねらう深さ：相手が前なら奥、後ろなら手前。ねらわないときは、まんなかあたり
    const aim = smart ? (depth < 0.52 ? 0.9 : 0.16) : 0.3 + random(state) * 0.5;
    const blunder = random(state) < p.blunder ? (random(state) < 0.5 ? -60 : 60) : 0;
    return {
        hits: state.hits, seat, since: state.frame, speed: p.speed, react: p.react,
        error: (random(state) * 2 - 1) * p.error + blunder,
        attack: random(state) < p.attack, aim,
        serveAt: 30 + Math.floor(random(state) * 60), serveX: 12 + Math.floor(random(state) * 68)
    };
}

const percent = (seat, x) => {
    const [lo, hi] = bounds(seat);
    return Math.round(clamp((x - lo) / (hi - lo) * 100, 0, 100));
};

/** 1刻み分の操作。send(command) で送る */
export function cpuStep(state, seat, send) {
    if (state.sub === 'point') return;
    if (!state.plan || state.plan.hits !== state.hits) state.plan = newPlan(state, seat);
    const plan = state.plan;
    const me = state.players[seat];
    const dir = forward(seat);
    const home = seat === 0 ? NET - 96 : NET + 96;
    const moveTo = (x) => send({ type: 'move', x: percent(seat, x) });

    if (state.sub === 'serve') {
        if (state.server !== seat) { moveTo(home); return; }
        moveTo(bounds(seat)[0] + (bounds(seat)[1] - bounds(seat)[0]) * plan.serveX / 100);
        if (state.wait === plan.serveAt + 20) send({ type: 'swing' });
        return;
    }
    if (state.frame - plan.since < plan.react) return;

    const ball = state.ball;
    const path = predict(ball);
    const stand = GROUND - BODY;
    const low = fallAt(path, seat, stand - 6);
    if (low < 0) { moveTo(home); return; }
    const touches = state.touches.side === seat ? state.touches.n : 0;
    // 打つ所（体の前後）：ねらう深さから逆に決める
    const off = clamp((0.58 - plan.aim) * 56, -20, 22);

    // 跳んで打てる球か：ネットより上で、自分の側を落ちてくる所がある
    if (plan.attack) {
        const high = fallAt(path, seat, NET_TOP - 24);
        const spot = high >= 0 ? path[high] : null;
        if (spot && spot.y < NET_TOP - 8 && Math.abs(spot.x - NET) < 130) {
            const x = spot.x - dir * off + plan.error;
            const [lo, hi] = bounds(seat);
            const reachable = Math.abs(clamp(x, lo, hi) - me.x) <= (high + 1) * plan.speed * 3.1 + 10;
            if (reachable) {
                moveTo(x);
                // 跳んで20刻みで、いちばん高くなる
                if (me.h === 0 && high <= 17 && high >= 8 && Math.abs(me.x - x) < 24) send({ type: 'jump' });
                if (me.h > 30) {
                    const dx = ball.x - me.x;
                    const dy = ball.y - (GROUND - BODY - me.h);
                    if (dx * dx + dy * dy < (REACH + 10) * (REACH + 10)) send({ type: 'swing' });
                }
                return;
            }
        }
    }

    const spot = path[low];
    // 3回目は返すしかない。1回目・2回目は、前に上げて次の攻めにつなぐ
    const x = spot.x - dir * (touches === 2 || !plan.attack ? off * 0.6 : 2) + plan.error;
    moveTo(x);
    // ネットの近くの高い球は、腕を振って返す
    if (me.h === 0 && touches >= 1 && plan.attack && low < 6 && Math.abs(spot.x - NET) > 130) send({ type: 'swing' });
}
