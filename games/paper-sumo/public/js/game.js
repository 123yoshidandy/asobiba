/**
 * 紙ずもうのルール（DOM に触れない）。席0は下、席1は上（CPU か、もう1人）
 * 土俵をたたくと自分の力士が跳ねて進む。続けてたたくと、ゆれが大きくなって押す力が弱くなり、あふれると転ぶ
 * 土俵の外に出るか、転んだら負け。2番勝った方の勝ち。60 分の 1 秒の固定の刻み
 * 操作（applyCommand）：{ type: 'tap', seat, x }  x：たたいた所（-100 左〜100 右。その力士から見た向き）
 */

import { nextRandom } from './random.js';
import { cpuTap } from './cpu-player.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const CENTER = { x: 180, y: 180 };
export const RING = 150;
export const BODY = 30;                 // 力士の半径
export const WINS = 2;
export const COOL = 6;
const READY = 70;
const AFTER = 100;
const SHRINK_AFTER = 20 * FPS;          // 長い取組は、土俵が狭くなる
const WOBBLE = 0.3;
const GENTLE = 0.1;                     // やさしいの CPU と遊ぶ人は、ゆれが小さい
const CALM = 0.011;
const PUSH = 2.6;
const DRAG = 0.9;
const TURN = 70 * Math.PI / 180;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeMode = (mode) => (mode === 'two' ? 'two' : 'cpu');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const wrestler = (seat) => ({ x: CENTER.x, y: CENTER.y + (seat === 0 ? 55 : -55), vx: 0, vy: 0, wob: 0, cool: 0, since: 0, down: false, out: false });

export function createGame({ level = 'normal', seed = 1, mode = 'cpu' } = {}) {
    return {
        version: 1, level: normalizeLevel(level), mode: normalizeMode(mode), seed: seed >>> 0, cpuRng: seed >>> 0,
        phase: 'play', frame: 0, sub: 'ready', timer: READY, bout: 1, wins: [0, 0], ring: RING, fight: 0,
        w: [wrestler(0), wrestler(1)], last: null, log: []
    };
}

// その力士の「前」（相手の方）の角度
export function facing(state, seat) {
    const me = state.w[seat];
    const op = state.w[1 - seat];
    return Math.atan2(op.y - me.y, op.x - me.x);
}

// ゆれが小さいほど強く押せる
export const powerOf = (wob) => PUSH * (1 - 0.6 * clamp(wob, 0, 1));

function tap(state, seat, x, emit) {
    const me = state.w[seat];
    if (state.sub !== 'fight' || me.cool > 0) return false;
    const angle = facing(state, seat) + x / 100 * TURN;
    const power = powerOf(me.wob);
    me.vx += Math.cos(angle) * power;
    me.vy += Math.sin(angle) * power;
    me.cool = COOL;
    me.since = 0;
    const gentle = state.mode === 'cpu' && seat === 0 && state.level === 'easy';
    me.wob += gentle ? GENTLE : WOBBLE + Math.abs(x) / 100 * 0.04;
    emit?.({ type: 'tap', seat, x, power });
    if (me.wob > 1) me.down = true;
    return true;
}

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || command?.type !== 'tap') return false;
    const { seat, x } = command;
    if (!(seat === 0 || (seat === 1 && state.mode === 'two'))) return false;
    if (!Number.isInteger(x) || x < -100 || x > 100) return false;
    if (!tap(state, seat, x, emit)) return false;
    state.log.push([state.frame, seat, x]);
    return true;
}

// ゆれている力士ほど軽く、押されやすい
const massOf = (w) => 1.5 - clamp(w.wob, 0, 1);

function collide(state, emit) {
    const [a, b] = state.w;
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let d = Math.hypot(dx, dy);
    if (d >= BODY * 2) return;
    if (!d) { dx = 0; dy = -1; d = 1; }
    const nx = dx / d;
    const ny = dy / d;
    const ma = massOf(a);
    const mb = massOf(b);
    const overlap = BODY * 2 - d;
    a.x -= nx * overlap * mb / (ma + mb);
    a.y -= ny * overlap * mb / (ma + mb);
    b.x += nx * overlap * ma / (ma + mb);
    b.y += ny * overlap * ma / (ma + mb);
    const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (closing <= 0) return;
    const j = 1.6 * closing / (1 / ma + 1 / mb);
    a.vx -= j * nx / ma;
    a.vy -= j * ny / ma;
    b.vx += j * nx / mb;
    b.vy += j * ny / mb;
    if (closing > 1) emit?.({ type: 'clash' });
}

function finishBout(state, winner, reason, emit) {
    if (winner !== null) state.wins[winner]++;
    state.last = { winner, reason };
    state.sub = 'end';
    state.timer = AFTER;
    emit?.({ type: 'bout', winner, reason });
    if (winner !== null && state.wins[winner] >= WINS) {
        state.phase = 'over';
        emit?.({ type: 'over' });
    }
}

function judge(state, emit) {
    const lost = state.w.map(w => (w.down ? 'down' : w.out ? 'out' : null));
    if (!lost[0] && !lost[1]) return;
    if (lost[0] && lost[1]) finishBout(state, null, 'both', emit);       // 同時は取り直し
    else {
        const loser = lost[0] ? 0 : 1;
        finishBout(state, 1 - loser, lost[loser], emit);
    }
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (state.sub === 'ready') {
        if (--state.timer <= 0) {
            state.sub = 'fight';
            state.fight = 0;
            emit?.({ type: 'go' });
        }
        return;
    }
    if (state.sub === 'end') {
        if (--state.timer <= 0) {
            state.bout++;
            state.sub = 'ready';
            state.timer = READY;
            state.ring = RING;
            state.w = [wrestler(0), wrestler(1)];
        }
        return;
    }
    state.fight++;
    if (state.fight > SHRINK_AFTER) state.ring = Math.max(BODY, state.ring - 0.12);
    for (const w of state.w) {
        if (w.cool > 0) w.cool--;
        w.since++;
        w.wob = Math.max(0, w.wob - CALM);
    }
    if (state.mode === 'cpu') {
        const x = cpuTap(state, 1);
        if (x !== null) tap(state, 1, x, emit);
    }
    for (const w of state.w) {
        w.x += w.vx;
        w.y += w.vy;
        w.vx *= DRAG;
        w.vy *= DRAG;
    }
    collide(state, emit);
    for (const w of state.w) w.out = Math.hypot(w.x - CENTER.x, w.y - CENTER.y) > state.ring;
    judge(state, emit);
}

export const outcomeOf = (state) => ({ score: state.wins[0], won: state.wins[0] > state.wins[1] });

// 記録（[刻み, 席, x] の並び）を、同じ刻みで入れ直す
export function replay({ level, seed, mode }, log, frames) {
    const state = createGame({ level, seed, mode });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, seat, x] = log[at++];
            applyCommand(state, { type: 'tap', seat, x });
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (![saved.cpuRng, saved.frame, saved.timer, saved.bout, saved.ring, saved.fight].every(Number.isFinite)) return null;
    if (!['ready', 'fight', 'end'].includes(saved.sub) || !['cpu', 'two'].includes(saved.mode)) return null;
    if (![saved.wins, saved.w, saved.log].every(Array.isArray) || saved.w.length !== 2) return null;
    return JSON.parse(JSON.stringify(saved));
}
