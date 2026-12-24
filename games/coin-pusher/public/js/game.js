/**
 * 動く板で実を押し出して受け皿に集めるゲームのルール（DOM に触れない）
 *
 * 台は横 0〜100、縦 0〜130（下が手前）。奥の板が行き来して実を押し、実どうしは押し合う（勢いは持たない）
 * 時間は 60 分の 1 秒の固定の刻み。落ちる実の種類は seed の乱数で決まる
 * 操作は drop（落とす横の位置）だけ。[刻み, x] で記録して再現する
 */

import { nextRandom } from './random.js';

export const FPS = 60;
export const W = 100;
export const H = 130;
export const R = 4.6;
export const FRONT = 118;                 // ここを越えると受け皿
export const PUSHER = { min: 16, max: 42, period: 200 };
export const DROP_Y = 26;
export const FALL = 24;                   // 落ちるまでの刻み
export const COOLDOWN = 36;
export const MAX_ITEMS = 120;             // 台の上に置ける数
const SETTLE = PUSHER.period * 2;         // 持ち玉がなくなってから終わるまで
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const RULES = {
    easy: { stock: 50, gutter: 5.6, gutterY: 106, target: 70 },
    normal: { stock: 40, gutter: 7, gutterY: 98, target: 60 },
    strong: { stock: 32, gutter: 8, gutterY: 88, target: 45 }
};
export const KINDS = {
    glass: { name: 'おはじき', points: 1, bonus: 0, weight: 0.7 },
    acorn: { name: 'どんぐり', points: 3, bonus: 0, weight: 0.2 },
    walnut: { name: 'くるみ', points: 5, bonus: 2, weight: 0.07 },
    chestnut: { name: '金の栗', points: 15, bonus: 5, weight: 0.03 }
};

export const normalizeLevel = (value) => (LEVELS.includes(value) ? value : 'normal');
const round = (value) => Math.round(value * 1000) / 1000 || 0;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function random(state) {
    const { value, state: next } = nextRandom(state.rng);
    state.rng = next;
    return value;
}

function pickKind(state) {
    let v = random(state);
    for (const [kind, { weight }] of Object.entries(KINDS)) {
        v -= weight;
        if (v < 0) return kind;
    }
    return 'glass';
}

// 板の先の位置
export function faceAt(tick) {
    const u = (tick % PUSHER.period) / PUSHER.period;
    const s = u < 0.5 ? u * 2 : 2 - u * 2;
    return PUSHER.min + (PUSHER.max - PUSHER.min) * s * s * (3 - 2 * s);
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const difficulty = normalizeLevel(level);
    const state = {
        level: difficulty, seed: seed >>> 0, rng: seed >>> 0, phase: 'play', tick: 0, score: 0,
        stock: RULES[difficulty].stock, items: [], falling: [], cool: 0, idle: 0, nextId: 1, next: 'glass', got: 0, lost: 0, log: []
    };
    // はじめの実は、板の先から手前の端まで、すき間なく並べる
    for (let row = 0; row < 9; row++) {
        for (let col = 0; col < (row % 2 ? 10 : 11); col++) {
            const x = R + col * 9.08 + (row % 2 ? 4.54 : 0);
            const y = 46.8 + row * 8;
            state.items.push({ id: state.nextId++, kind: pickKind(state), x: round(clamp(x, R, W - R)), y: round(y + (random(state) - 0.5) * 0.4) });
        }
    }
    state.next = pickKind(state);
    return state;
}

export function applyCommand(state, command, onEvent = () => {}) {
    if (state.phase !== 'play' || command?.type !== 'drop' || !Number.isFinite(command.x)) return false;
    if (state.stock <= 0 || state.cool > 0 || state.items.length + state.falling.length >= MAX_ITEMS) return false;
    const x = round(clamp(command.x, R, W - R));
    state.falling.push({ id: state.nextId++, kind: state.next, x, left: FALL });
    state.next = pickKind(state);
    state.stock -= 1;
    state.cool = COOLDOWN;
    state.idle = 0;
    state.log.push([state.tick, x]);
    onEvent({ type: 'drop' });
    return true;
}

// 重なりを少しずつ押し分ける。1回に動かす量に上限があり、実は弾け飛ばない
function separate(items, face) {
    for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < items.length; i++) {
            const a = items[i];
            for (let j = i + 1; j < items.length; j++) {
                const b = items[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const need = R * 2;
                if (dx >= need || dx <= -need || dy >= need || dy <= -need) continue;
                const d = Math.sqrt(dx * dx + dy * dy);
                if (d >= need) continue;
                const push = Math.min(1.2, need - d) / 2;
                const nx = d > 0.001 ? dx / d : 0;
                const ny = d > 0.001 ? dy / d : 1;
                a.x -= nx * push;
                a.y -= ny * push;
                b.x += nx * push;
                b.y += ny * push;
            }
        }
        for (const item of items) {
            item.x = clamp(item.x, R, W - R);
            item.y = Math.max(item.y, face + R);
        }
    }
    for (const item of items) {
        item.x = round(item.x);
        item.y = round(item.y);
    }
}

export function step(state, onEvent = () => {}) {
    if (state.phase !== 'play') return;
    const rules = RULES[state.level];
    state.tick += 1;
    if (state.cool > 0) state.cool -= 1;
    const face = faceAt(state.tick);

    for (const f of state.falling) f.left -= 1;
    for (const f of state.falling.filter((v) => v.left <= 0)) {
        state.items.push({ id: f.id, kind: f.kind, x: f.x, y: round(Math.max(DROP_Y, face + R)) });
        onEvent({ type: 'land' });
    }
    state.falling = state.falling.filter((v) => v.left > 0);

    separate(state.items, face);

    state.items = state.items.filter((item) => {
        if (item.y > FRONT) {
            const { points, bonus } = KINDS[item.kind];
            state.score += points;
            state.stock += bonus;
            state.got += 1;
            onEvent({ type: 'got', kind: item.kind });
            return false;
        }
        if (item.y > rules.gutterY && (item.x < rules.gutter || item.x > W - rules.gutter)) {
            state.lost += 1;
            onEvent({ type: 'lost', kind: item.kind });
            return false;
        }
        return true;
    });

    if (state.stock <= 0 && !state.falling.length) {
        state.idle += 1;
        if (state.idle >= SETTLE) {
            state.phase = 'over';
            onEvent({ type: 'over' });
        }
    } else {
        state.idle = 0;
    }
}

export const outcomeOf = (state) => ({ score: state.score, won: state.score >= RULES[state.level].target });

export function replay(options, log, endTick = 0) {
    const state = createGame(options);
    for (const [tick, x] of log) {
        while (state.tick < tick && state.phase === 'play') step(state);
        if (state.tick !== tick || !applyCommand(state, { type: 'drop', x })) throw new Error('記録を再現できません');
    }
    while (state.tick < endTick && state.phase === 'play') step(state);
    return state;
}

export function restore(saved) {
    if (!saved || !LEVELS.includes(saved.level) || !Array.isArray(saved.items) || !Array.isArray(saved.falling) || !Array.isArray(saved.log) || saved.phase !== 'play') return null;
    return structuredClone(saved);
}
