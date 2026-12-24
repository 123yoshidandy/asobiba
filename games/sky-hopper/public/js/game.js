/**
 * 足場を跳ねて登るゲームのルール（DOM に触れない）
 *
 * 横は 0〜100 で左右の端がつながる。高さは上向きに増える。時間は 60 分の 1 秒の固定の刻み
 * 足場は seed の乱数で、下から順に作る。次の足場までの高さは、ひと跳びで届く範囲に収める
 * 操作は move（指を横に動かした量）だけ。[刻み, 量] で記録して再現する
 */

import { nextRandom } from './random.js';

export const FPS = 60;
export const W = 100;
export const VIEW = 150;
export const GRAVITY = 0.09;
export const JUMP = 2.6;                 // ふつうの跳び（高さ約 36）
export const SPRING = 4.2;
export const SPEED = 2.2;                // 横に寄る速さ（1刻みあたり）
const LEAD = 30;                         // 指の位置は、人形からこれより先には行かない
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const RULES = {
    easy: { gap: [14, 21], width: 24, moving: 0.08, breaking: 0.08, spring: 0.08, target: 100 },
    normal: { gap: [18, 27], width: 19, moving: 0.18, breaking: 0.14, spring: 0.06, target: 150 },
    strong: { gap: [21, 30], width: 15, moving: 0.3, breaking: 0.2, spring: 0.04, target: 150 }
};

export const normalizeLevel = (value) => (LEVELS.includes(value) ? value : 'normal');
const round = (value) => Math.round(value * 1000) / 1000 || 0;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const mod = (value) => round(((value % W) + W) % W);
// 左右がつながった台の上の、近い方の差（-50〜50）
export const wrapDelta = (value) => ((value % W) + W * 1.5) % W - W / 2;

export function platformX(p, tick) {
    if (p.kind !== 'moving') return p.x;
    const span = W - p.w;
    const u = (p.phase + tick * p.speed) % (span * 2);
    return round(p.w / 2 + (u <= span ? u : span * 2 - u));
}

function random(state) {
    const { value, state: next } = nextRandom(state.rng);
    state.rng = next;
    return value;
}

// 画面の上の方まで、足場を足す。壊れる足場は続けず、前後の間を詰めて、飛ばしても届くようにする
function generate(state) {
    const rules = RULES[state.level];
    while (state.top.y < state.camera + VIEW + 40) {
        const prev = state.top;
        const high = Math.min(1, prev.y / 1500);          // 高いほど、間が広く・動く足場が増える
        const breaking = prev.kind !== 'break' && state.count > 4 && random(state) < rules.breaking;
        const tight = breaking || prev.kind === 'break';
        const [lo, hi] = rules.gap;
        const gap = tight ? 12 + random(state) * 4 : lo + (hi - lo) * Math.max(random(state), high * random(state));
        const w = rules.width;
        const kind = breaking ? 'break' : state.count > 3 && random(state) < rules.moving + high * 0.15 ? 'moving' : 'solid';
        const x = round(clamp(mod(prev.x + (random(state) * 2 - 1) * 42), w / 2, W - w / 2));
        const p = { id: state.count, x, y: round(prev.y + gap), w, kind };
        if (kind === 'moving') {
            p.phase = round(x - w / 2);
            p.speed = round(0.25 + random(state) * 0.35 + high * 0.15);
        }
        if (kind === 'solid' && random(state) < rules.spring) p.spring = true;
        state.platforms.push(p);
        state.top = { x, y: p.y, kind };
        state.count += 1;
    }
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const state = {
        level: normalizeLevel(level), seed: seed >>> 0, rng: seed >>> 0, phase: 'play', tick: 0, started: false,
        x: 50, y: 0, vy: JUMP, target: 50, camera: -12, best: 0, score: 0,
        platforms: [{ id: 0, x: 50, y: 0, w: 46, kind: 'solid' }], top: { x: 50, y: 0, kind: 'solid' }, count: 1, log: []
    };
    generate(state);
    return state;
}

export function applyCommand(state, command) {
    if (state.phase !== 'play' || command?.type !== 'move' || !Number.isFinite(command.dx)) return false;
    const dx = round(clamp(command.dx, -LEAD, LEAD));
    state.target = mod(state.x + clamp(wrapDelta(state.target - state.x) + dx, -LEAD, LEAD));
    state.started = true;
    state.log.push([state.tick, dx]);
    return true;
}

export function step(state, onEvent = () => {}) {
    if (state.phase !== 'play' || !state.started) return;
    state.tick += 1;
    state.x = mod(state.x + clamp(wrapDelta(state.target - state.x), -SPEED, SPEED));
    const before = state.y;
    state.vy = round(state.vy - GRAVITY);
    state.y = round(state.y + state.vy);
    if (state.vy < 0) {
        let hit = null;
        for (const p of state.platforms) {
            if (p.broken || p.y > before || p.y < state.y || (hit && p.y <= hit.y)) continue;
            if (Math.abs(wrapDelta(state.x - platformX(p, state.tick))) <= p.w / 2 + 3) hit = p;
        }
        if (hit) {
            state.y = hit.y;
            state.vy = hit.spring ? SPRING : JUMP;
            if (hit.kind === 'break') hit.broken = state.tick;
            onEvent({ type: hit.spring ? 'spring' : hit.kind === 'break' ? 'break' : 'bounce' });
        }
    }
    state.camera = round(Math.max(state.camera, state.y - 80));
    state.best = Math.max(state.best, state.y);
    const score = Math.floor(state.best / 10);
    if (score >= RULES[state.level].target && state.score < RULES[state.level].target) onEvent({ type: 'goal' });
    state.score = score;
    state.platforms = state.platforms.filter((p) => p.y > state.camera - 12);
    generate(state);
    if (state.y < state.camera - 6) {
        state.phase = 'over';
        onEvent({ type: 'over' });
    }
}

export const outcomeOf = (state) => ({ score: state.score, won: state.score >= RULES[state.level].target });

export function replay(options, log, endTick = 0) {
    const state = createGame(options);
    for (const [tick, dx] of log) {
        while (state.tick < tick && state.phase === 'play') step(state);
        if (state.tick !== tick || !applyCommand(state, { type: 'move', dx })) throw new Error('記録を再現できません');
    }
    while (state.tick < endTick && state.phase === 'play') step(state);
    return state;
}

export function restore(saved) {
    if (!saved || !LEVELS.includes(saved.level) || !Array.isArray(saved.platforms) || !Array.isArray(saved.log) || !saved.top || saved.phase !== 'play') return null;
    return structuredClone(saved);
}
