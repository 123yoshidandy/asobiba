/**
 * 降ってくる火の玉を花火の爆風で消して、町を守るゲームのルール（DOM に触れない）
 *
 * 台は横 0〜100、縦 0〜140（下向き）。地面は y = 128。時間は 60 分の 1 秒の固定の刻み
 * 火の玉の出る順と行き先は seed の乱数で決まる。操作は fire（撃つ場所）だけ。[刻み, x, y] で記録して再現する
 */

import { nextRandom } from './random.js';

export const FPS = 60;
export const W = 100;
export const H = 140;
export const GROUND = 128;
export const LAUNCHER = { x: 50, y: 122 };
export const HOUSES = [8, 21, 34, 66, 79, 92];
export const WAVES = 8;
export const SHOT_SPEED = 2.6;
export const BLAST = { r: 11, grow: 16, hold: 14, shrink: 20 };
export const MAX_SHOTS = 6;              // 同時に飛ばせる弾
const CHAIN_R = 6;
const INTERVAL = 60;                     // 波の間の休み
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const RULES = {
    easy: { speed: 0.14, count: 5, ammo: 2, split: 0 },
    normal: { speed: 0.19, count: 7, ammo: 1.6, split: 0.2 },
    strong: { speed: 0.28, count: 9, ammo: 1.25, split: 0.35 }
};

export const normalizeLevel = (value) => (LEVELS.includes(value) ? value : 'normal');
const round = (value) => Math.round(value * 1000) / 1000 || 0;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (dx, dy) => Math.sqrt(dx * dx + dy * dy);

function random(state) {
    const { value, state: next } = nextRandom(state.rng);
    state.rng = next;
    return value;
}

export const waveSize = (level, wave) => RULES[level].count + (wave - 1) * 2;
export const waveAmmo = (level, wave) => Math.ceil(waveSize(level, wave) * RULES[level].ammo);
const speedOf = (level, wave) => RULES[level].speed * (1 + (wave - 1) * 0.08);

// 残っている家を主に狙い、ときどき地面のどこかへ落ちる
function aimAt(state) {
    const alive = HOUSES.filter((_, i) => state.houses[i]);
    if (alive.length && random(state) < 0.8) return alive[Math.floor(random(state) * alive.length)];
    return 4 + random(state) * 92;
}

function spawn(state, x, y, speed, split) {
    const tx = aimAt(state);
    const d = distance(tx - x, GROUND - y);
    const meteor = { id: state.nextId++, x: round(x), y: round(y), vx: round((tx - x) / d * speed), vy: round((GROUND - y) / d * speed) };
    if (split) meteor.split = round(40 + random(state) * 30);
    state.meteors.push(meteor);
}

function startWave(state, wave) {
    state.wave = wave;
    state.ammo = waveAmmo(state.level, wave);
    state.left = waveSize(state.level, wave);
    state.next = INTERVAL;
    state.rest = 0;
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const state = {
        level: normalizeLevel(level), seed: seed >>> 0, rng: seed >>> 0, phase: 'play', tick: 0, score: 0,
        houses: HOUSES.map(() => true), meteors: [], shots: [], blasts: [], nextId: 1, log: []
    };
    startWave(state, 1);
    return state;
}

export function applyCommand(state, command, onEvent = () => {}) {
    if (state.phase !== 'play' || command?.type !== 'fire' || !Number.isFinite(command.x) || !Number.isFinite(command.y)) return false;
    if (state.ammo <= 0 || state.rest > 0 || state.shots.length >= MAX_SHOTS) return false;
    const x = round(clamp(command.x, 2, W - 2));
    const y = round(clamp(command.y, 4, LAUNCHER.y - 6));
    const d = distance(x - LAUNCHER.x, y - LAUNCHER.y);
    const ticks = Math.max(1, Math.ceil(d / SHOT_SPEED));
    state.shots.push({ x: LAUNCHER.x, y: LAUNCHER.y, tx: x, ty: y, vx: round((x - LAUNCHER.x) / ticks), vy: round((y - LAUNCHER.y) / ticks), left: ticks });
    state.ammo -= 1;
    state.log.push([state.tick, x, y]);
    onEvent({ type: 'fire' });
    return true;
}

export function blastRadius(blast) {
    const { grow, hold, shrink } = BLAST;
    if (blast.age < grow) return blast.r * (blast.age + 1) / grow;
    if (blast.age < grow + hold) return blast.r;
    return Math.max(0, blast.r * (1 - (blast.age - grow - hold) / shrink));
}

function land(state, meteor, onEvent) {
    state.blasts.push({ x: meteor.x, y: GROUND, r: CHAIN_R, age: 0, ground: true });
    let hit = false;
    HOUSES.forEach((x, i) => {
        if (state.houses[i] && Math.abs(meteor.x - x) <= 6) {
            state.houses[i] = false;
            hit = true;
        }
    });
    onEvent({ type: hit ? 'house' : 'ground' });
}

export function step(state, onEvent = () => {}) {
    if (state.phase !== 'play') return;
    state.tick += 1;

    if (state.rest > 0) {
        state.rest -= 1;
        if (state.rest === 0) {
            startWave(state, state.wave + 1);
            onEvent({ type: 'wave' });
        }
        return;
    }

    if (state.left > 0) {
        state.next -= 1;
        if (state.next <= 0) {
            const split = state.wave >= 3 && random(state) < RULES[state.level].split;
            spawn(state, 4 + random(state) * 92, 0, speedOf(state.level, state.wave) * (0.85 + random(state) * 0.3), split);
            state.left -= 1;
            // 波が進むほど、間を詰める
            state.next = Math.round(Math.max(24, 80 - state.wave * 6) * (0.6 + random(state) * 0.8));
        }
    }

    for (const shot of [...state.shots]) {
        shot.left -= 1;
        shot.x = round(shot.x + shot.vx);
        shot.y = round(shot.y + shot.vy);
        if (shot.left <= 0) {
            state.shots.splice(state.shots.indexOf(shot), 1);
            state.blasts.push({ x: shot.tx, y: shot.ty, r: BLAST.r, age: 0 });
            onEvent({ type: 'burst' });
        }
    }

    for (const blast of state.blasts) blast.age += 1;
    state.blasts = state.blasts.filter((b) => b.age < BLAST.grow + BLAST.hold + BLAST.shrink);

    for (const meteor of [...state.meteors]) {
        meteor.x = round(meteor.x + meteor.vx);
        meteor.y = round(meteor.y + meteor.vy);
        const hit = state.blasts.some((b) => !b.ground && distance(meteor.x - b.x, meteor.y - b.y) <= blastRadius(b) + 1.5);
        if (hit) {
            state.meteors.splice(state.meteors.indexOf(meteor), 1);
            state.blasts.push({ x: meteor.x, y: meteor.y, r: CHAIN_R, age: 0 });
            state.score += 25;
            onEvent({ type: 'kill' });
        } else if (meteor.y >= GROUND) {
            state.meteors.splice(state.meteors.indexOf(meteor), 1);
            land(state, meteor, onEvent);
        } else if (meteor.split && meteor.y >= meteor.split) {
            delete meteor.split;
            spawn(state, meteor.x, meteor.y, speedOf(state.level, state.wave), false);
        }
    }

    if (!state.houses.some(Boolean)) {
        state.phase = 'over';
        onEvent({ type: 'over' });
        return;
    }

    if (state.left === 0 && !state.meteors.length && !state.shots.length && !state.blasts.length) {
        const houses = state.houses.filter(Boolean).length;
        const bonus = state.ammo * 5 + houses * 100;
        state.score += bonus;
        onEvent({ type: 'clear', wave: state.wave, bonus, ammo: state.ammo, houses });
        if (state.wave >= WAVES) {
            state.phase = 'over';
            state.cleared = true;
            onEvent({ type: 'over' });
        } else {
            state.rest = 120;
        }
    }
}

export const outcomeOf = (state) => ({ score: state.score, won: Boolean(state.cleared) });

export function replay(options, log, endTick = 0) {
    const state = createGame(options);
    for (const [tick, x, y] of log) {
        while (state.tick < tick && state.phase === 'play') step(state);
        if (state.tick !== tick || !applyCommand(state, { type: 'fire', x, y })) throw new Error('記録を再現できません');
    }
    while (state.tick < endTick && state.phase === 'play') step(state);
    return state;
}

export function restore(saved) {
    if (!saved || !LEVELS.includes(saved.level) || !Array.isArray(saved.meteors) || !Array.isArray(saved.houses) || !Array.isArray(saved.log) || saved.phase !== 'play') return null;
    return structuredClone(saved);
}
