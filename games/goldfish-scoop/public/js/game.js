/**
 * 金魚すくいのルール（DOM に触れない）
 *
 * 水そうは 100×130。時間は 60 分の 1 秒の固定の刻みで進む
 * 紙の傷み：水につけている時間、動かす速さ、引き上げるときの魚の重さ。傷みが紙の強さに届くと破れる
 * 魚の動きは seed 付きの乱数で決まり、同じ seed と操作なら同じ結果になる
 * 操作は touch（指の位置と、水につけているか）と cancel（一時停止で、すくわずに上げる）。[刻み, x, y, 種類] で記録する
 */

import { nextRandom } from './random.js';

export const FPS = 60;
export const POOL = { w: 100, h: 130 };
export const RADIUS = 12;
export const POIS = 3;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const RULES = {
    easy: { paper: 140, speed: 0.22, target: 12 },
    normal: { paper: 100, speed: 0.3, target: 10 },
    strong: { paper: 75, speed: 0.4, target: 6 }
};
export const KINDS = {
    red: { name: '赤い金魚', r: 4, weight: 1, points: 1, color: '#ff5a36' },
    pied: { name: '紅白の金魚', r: 5, weight: 1.8, points: 2, color: '#ff8a5c' },
    black: { name: '黒い出目金', r: 6, weight: 3, points: 3, color: '#2a2230' },
    big: { name: '大きな金魚', r: 8, weight: 5, points: 5, color: '#e8a21c' }
};
const FISH = ['red', 'red', 'red', 'red', 'red', 'red', 'red', 'pied', 'pied', 'pied', 'black', 'black', 'big'];
// 傷み：水につけている間（刻みごと）、速く動かした分、引き上げるとき
export const WET = 0.09;
const SAFE_SPEED = 0.55;
const DRAG = 2;
const LIFT = 3;
const HEAVY = 5;

export const normalizeLevel = (value) => (LEVELS.includes(value) ? value : 'normal');
const round = (value) => Math.round(value * 1000) / 1000 || 0;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function random(state) {
    const next = nextRandom(state.rng);
    state.rng = next.state;
    return next.value;
}

function newFish(state, kind) {
    const { r } = KINDS[kind];
    const angle = random(state) * Math.PI * 2;
    return {
        id: state.nextId++, kind,
        x: round(r + random(state) * (POOL.w - r * 2)), y: round(r + random(state) * (POOL.h - r * 2)),
        vx: round(Math.cos(angle)), vy: round(Math.sin(angle)), flee: 0
    };
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const difficulty = normalizeLevel(level);
    const state = {
        level: difficulty, seed: seed >>> 0, rng: seed >>> 0, phase: 'play', tick: 0, nextId: 0,
        poi: { x: 50, y: 65 }, input: { x: 50, y: 65, down: false }, speed: 0,
        pois: POIS, damage: 0, score: 0, caught: 0, fish: [], log: []
    };
    state.fish = FISH.map((kind) => newFish(state, kind));
    return state;
}

export const paperLeft = (state) => clamp(1 - state.damage / RULES[state.level].paper, 0, 1);
const fishInRing = (state) => state.fish.filter((f) => Math.hypot(f.x - state.poi.x, f.y - state.poi.y) < RADIUS - KINDS[f.kind].r * 0.3);
export const liftDamage = (load) => LIFT + (load > 0 ? load ** 1.5 * HEAVY : 0);

function tear(state, onEvent) {
    state.pois -= 1;
    state.damage = 0;
    state.input.down = false;
    onEvent({ type: 'tear', left: state.pois });
    if (state.pois <= 0) {
        state.phase = 'over';
        onEvent({ type: 'over' });
    }
}

// 紙を引き上げる。中の魚の重さに耐えれば、すくえる
function lift(state, onEvent) {
    state.input.down = false;
    const inside = fishInRing(state);
    state.damage = round(state.damage + liftDamage(inside.reduce((sum, f) => sum + KINDS[f.kind].weight, 0)));
    if (state.damage >= RULES[state.level].paper) {
        tear(state, onEvent);
        return;
    }
    for (const fish of inside) {
        state.fish.splice(state.fish.indexOf(fish), 1);
        state.caught += 1;
        state.score += KINDS[fish.kind].points;
        // すくった分は、同じ種類を足す（水そうは減らない）
        state.fish.push(newFish(state, fish.kind));
    }
    onEvent({ type: 'lift', kinds: inside.map((f) => f.kind) });
}

export function applyCommand(state, command, onEvent = () => {}) {
    if (state.phase !== 'play') return false;
    if (command?.type === 'cancel') {
        if (!state.input.down) return false;
        state.input.down = false;
        state.log.push([state.tick, 0, 0, 3]);
        return true;
    }
    if (command?.type !== 'touch' || !Number.isFinite(command.x) || !Number.isFinite(command.y)) return false;
    const x = Math.round(clamp(command.x, 0, POOL.w)) || 0;
    const y = Math.round(clamp(command.y, 0, POOL.h)) || 0;
    const down = Boolean(command.down);
    const was = state.input.down;
    if (!down && !was) return false;
    if (down && was && x === state.input.x && y === state.input.y) return false;
    const kind = down ? (was ? 2 : 1) : 0;
    state.input = { x, y, down };
    // 同じ刻みの中の動きは、最後の1つだけ残す
    const last = state.log[state.log.length - 1];
    if (kind === 2 && last?.[3] === 2 && last[0] === state.tick) state.log.pop();
    state.log.push([state.tick, x, y, kind]);
    if (kind === 1) {
        state.poi = { x, y };
        state.speed = 0;
        onEvent({ type: 'dip' });
    } else if (kind === 0) {
        lift(state, onEvent);
    }
    return true;
}

function swim(state, fish) {
    const rule = RULES[state.level];
    const { r, weight } = KINDS[fish.kind];
    // ときどき向きを変える
    const turn = (random(state) - 0.5) * 0.24;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    let vx = fish.vx * cos - fish.vy * sin;
    let vy = fish.vx * sin + fish.vy * cos;
    // 水の中の紙が速く動くと、近くの魚は逃げる
    const dx = fish.x - state.poi.x;
    const dy = fish.y - state.poi.y;
    const d = Math.hypot(dx, dy);
    if (state.input.down && state.speed > 0.35 && d > 0 && d < RADIUS * 2.2) {
        vx = dx / d;
        vy = dy / d;
        fish.flee = 30;
    }
    const pace = rule.speed * (fish.flee > 0 ? 2.4 : 1) / Math.sqrt(weight) * 1.2;
    fish.flee = Math.max(0, fish.flee - 1);
    let x = fish.x + vx * pace;
    let y = fish.y + vy * pace;
    if (x < r || x > POOL.w - r) { vx = -vx; x = clamp(x, r, POOL.w - r); }
    if (y < r || y > POOL.h - r) { vy = -vy; y = clamp(y, r, POOL.h - r); }
    const length = Math.hypot(vx, vy) || 1;
    Object.assign(fish, { x: round(x), y: round(y), vx: round(vx / length), vy: round(vy / length) });
}

export function step(state, onEvent = () => {}) {
    if (state.phase !== 'play') return;
    state.tick += 1;
    if (state.input.down) {
        // 紙は指を少し遅れて追う
        const nx = round(state.poi.x + (state.input.x - state.poi.x) * 0.3);
        const ny = round(state.poi.y + (state.input.y - state.poi.y) * 0.3);
        state.speed = round(Math.hypot(nx - state.poi.x, ny - state.poi.y));
        state.poi = { x: nx, y: ny };
        state.damage = round(state.damage + WET + Math.max(0, state.speed - SAFE_SPEED) * DRAG);
        if (state.damage >= RULES[state.level].paper) tear(state, onEvent);
    } else {
        state.speed = 0;
    }
    for (const fish of state.fish) swim(state, fish);
}

export const outcomeOf = (state) => ({ score: state.score, won: state.score >= RULES[state.level].target });

export function replay(options, log) {
    const state = createGame(options);
    for (const [tick, x, y, kind] of log) {
        while (state.tick < tick && state.phase === 'play') step(state);
        const command = kind === 3 ? { type: 'cancel' } : { type: 'touch', x, y, down: kind !== 0 };
        if (state.tick !== tick || !applyCommand(state, command)) throw new Error('記録を再現できません');
    }
    return state;
}

export function restore(saved) {
    if (!saved || !LEVELS.includes(saved.level) || !Array.isArray(saved.fish) || !Array.isArray(saved.log) || !saved.input || !saved.poi || saved.phase !== 'play') return null;
    const state = structuredClone(saved);
    applyCommand(state, { type: 'cancel' });
    return state;
}
