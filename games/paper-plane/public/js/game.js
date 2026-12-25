/**
 * 紙飛行機のルール（DOM に触れない）。長さは m、60 分の 1 秒の固定の刻みで進めるので、画面の速さに左右されない
 * 風の帯と輪は、seed と場所の番号だけで決まる
 * 操作（applyCommand）：
 *   { type: 'throw', power（0〜1000）, angle（度。-10〜60） }
 *   { type: 'input', bits }   押しているボタン（1 上げ・2 下げ）
 */

import { sin, cos } from './det-math.js';
import { createRandom } from './random.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// goal：成功の距離 / odds：風の帯の出る割合（上昇・追い風・下降・向かい風。残りは無風） / ring：輪の半径
export const RULES = {
    easy: { goal: 120, ring: 2.3, odds: [0.55, 0.15, 0.05, 0.05], wind: 1 },
    normal: { goal: 200, ring: 1.8, odds: [0.4, 0.12, 0.14, 0.12], wind: 1 },
    strong: { goal: 300, ring: 1.4, odds: [0.36, 0.1, 0.18, 0.18], wind: 1.15 }
};
// drag：速いほど効く抵抗 / rate：向きを変える速さ / trim：手を離したときの向き / sink：沈む速さ / stall：失速する速さ
export const FOLDS = {
    turn: { name: 'よく曲がる', drag: 0.011, rate: 2, trim: -0.09, sink: 0.25, stall: 4 },
    straight: { name: 'まっすぐ', drag: 0.0072, rate: 0.95, trim: -0.1, sink: 0.25, stall: 5 },
    float: { name: '長く浮く', drag: 0.015, rate: 1.25, trim: -0.065, sink: 0.22, stall: 3 }
};
export const START_HEIGHT = 10;
export const SEGMENT = 30;          // 風の帯の間かく
export const RING_GAP = 34;
export const RING_POINT = 20;
export const CEILING = 34;
export const ZONE_NAMES = { up: '上昇', down: '下降', tail: '追い風', head: '向かい風' };

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeFold = (fold) => (Object.hasOwn(FOLDS, fold) ? fold : 'straight');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createGame({ level = 'normal', seed = 1, fold = 'straight' } = {}) {
    return {
        version: 1, level: normalizeLevel(level), fold: normalizeFold(fold), seed: seed >>> 0,
        phase: 'play', frame: 0, sub: 'aim', x: 0, h: START_HEIGHT, v: 0, g: 0, input: 0, rings: 0, ring: 0, log: []
    };
}

// i 番目の風の帯。なければ null。{ type, from, to, power }
export function zoneAt(state, i) {
    if (i < 0) return null;
    const next = createRandom((state.seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0);
    const rule = RULES[state.level];
    let pick = next();
    // 最初の帯は、必ず上昇の風
    if (i === 0) pick = 0;
    const type = ['up', 'tail', 'down', 'head'].find((_, k) => (pick -= rule.odds[k]) < 0);
    if (!type) return null;
    const from = i * SEGMENT + 8 + next() * 6;
    const width = 10 + next() * 8;
    const strength = { up: 1.3 + next() * 0.9, down: 1 + next() * 0.9, tail: 2 + next() * 1.5, head: 1.6 + next() * 1.4 }[type];
    // 遠くへ行くほど日がかげって、上昇の風は弱くなる（いつかは地面に降りる）
    const fade = type === 'up' ? Math.max(0.1, 1 - from / (rule.goal * 3)) : 1;
    return { type, from, to: from + width, power: strength * rule.wind * fade };
}

export function windAt(state, x) {
    const zone = zoneAt(state, Math.floor(x / SEGMENT));
    const inside = zone && x >= zone.from && x <= zone.to;
    return {
        up: inside && zone.type === 'up' ? zone.power : inside && zone.type === 'down' ? -zone.power : 0,
        along: inside && zone.type === 'tail' ? zone.power : inside && zone.type === 'head' ? -zone.power : 0
    };
}

// i 番目の輪。{ x, h, r }
export function ringAt(state, i) {
    const next = createRandom((state.seed ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0);
    return { x: 24 + i * RING_GAP + next() * 10, h: 5 + next() * 9, r: RULES[state.level].ring };
}

export const scoreOf = (state) => Math.floor(state.x) + state.rings * RING_POINT;

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || !command) return false;
    if (command.type === 'throw') {
        const { power, angle } = command;
        if (state.sub !== 'aim' || !Number.isInteger(power) || power < 0 || power > 1000 || !Number.isInteger(angle) || angle < -10 || angle > 60) return false;
        state.log.push([state.frame, power, angle]);
        state.sub = 'fly';
        state.v = 7 + power / 1000 * 9;
        state.g = angle * Math.PI / 180;
        emit?.({ type: 'throw' });
        return true;
    }
    const { bits } = command;
    if (command.type !== 'input' || state.sub !== 'fly' || !Number.isInteger(bits) || bits < 0 || bits > 3 || bits === state.input) return false;
    state.input = bits;
    state.log.push([state.frame, bits]);
    return true;
}

export function step(state, emit) {
    if (state.phase !== 'play' || state.sub !== 'fly') return;
    state.frame++;
    const dt = 1 / FPS;
    const fold = FOLDS[state.fold];
    const stalled = state.v < fold.stall;
    const turn = (state.input & 1 ? 1 : 0) - (state.input & 2 ? 1 : 0);
    if (stalled) state.g -= 1.6 * dt;
    else if (turn) state.g += turn * fold.rate * dt;
    else state.g += (fold.trim - state.g) * fold.rate * dt;
    state.g = clamp(state.g, -1.2, 1.15);
    state.v = clamp(state.v + (-9.8 * sin(state.g) - fold.drag * state.v * state.v) * dt, 1.5, 24);
    const wind = windAt(state, state.x);
    const before = state.x;
    state.x += Math.max(0.5, state.v * cos(state.g) + wind.along) * dt;
    const lift = state.h >= CEILING && wind.up > 0 ? 0 : wind.up;
    state.h = Math.min(CEILING + 4, state.h + (state.v * sin(state.g) - fold.sink + lift) * dt);
    const ring = ringAt(state, state.ring);
    if (before < ring.x && state.x >= ring.x) {
        const through = Math.abs(state.h - ring.h) <= ring.r;
        if (through) state.rings++;
        state.ring++;
        if (through) emit?.({ type: 'ring' });
    }
    const { goal } = RULES[state.level];
    if (before < goal && state.x >= goal) emit?.({ type: 'goal' });
    if (state.h <= 0 || state.x > 3000) {
        state.h = Math.max(0, state.h);
        state.phase = 'over';
        state.input = 0;
        emit?.({ type: 'over' });
    }
}

export const outcomeOf = (state) => ({ score: scoreOf(state), won: state.x >= RULES[state.level].goal });

export function replay({ level, seed, fold }, log, frames) {
    const state = createGame({ level, seed, fold });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, a, angle] = log[at++];
            applyCommand(state, angle === undefined ? { type: 'input', bits: a } : { type: 'throw', power: a, angle });
        }
        if (state.frame >= frames || state.phase !== 'play' || state.sub !== 'fly') return state;
        step(state);
    }
}

export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || !Object.hasOwn(FOLDS, saved.fold)) return null;
    if (![saved.seed, saved.frame, saved.x, saved.h, saved.v, saved.g, saved.input, saved.rings, saved.ring].every(Number.isFinite)) return null;
    if (!['aim', 'fly'].includes(saved.sub) || !Array.isArray(saved.log)) return null;
    return JSON.parse(JSON.stringify(saved));
}
