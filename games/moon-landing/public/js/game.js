/**
 * 月への着陸のルール（DOM に触れない）。60 分の 1 秒の固定の刻みで進めるので、画面の速さに左右されない
 * 操作（applyCommand）：{ type: 'input', bits } 押しているボタン（1 左へ傾ける・2 右へ傾ける・4 噴射の足し算）
 * 最初の操作までは、時間が止まっている
 */

import { sin, cos } from './det-math.js';
import { nextRandom } from './random.js';
import { STAGES } from './stages.js';

export { STAGES };
export const FPS = 60;
export const W = 360;
export const H = 500;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// down・side：降りるときに許される速さ / tilt：許される傾き（度） / fuel：燃料の倍率 / level：指を離すとまっすぐに戻る速さ
export const RULES = {
    easy: { down: 34, side: 20, tilt: 20, fuel: 1.7, level: 1.4 },
    normal: { down: 24, side: 13, tilt: 12, fuel: 1.25, level: 0 },
    strong: { down: 18, side: 9, tilt: 8, fuel: 1, level: 0 }
};
export const THRUST = 2.4;          // 重力の何倍で噴射するか
export const TURN = 1.7;            // 傾く速さ（ラジアン毎秒）
export const FOOT = { x: 9, y: 11 };

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeStage = (n) => (Number.isInteger(n) && n >= 0 && n < STAGES.length ? n : 0);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createGame({ level = 'normal', seed = 1, stage = 0 } = {}) {
    const lv = normalizeLevel(level);
    const n = normalizeStage(stage);
    const [x, y, vx, vy] = STAGES[n].start;
    const fuel = STAGES[n].fuel * RULES[lv].fuel;
    return {
        version: 1, level: lv, stage: n, seed: seed >>> 0, gust: nextRandom(seed >>> 0).value * Math.PI * 2,
        phase: 'play', frame: 0, started: false, x, y, vx, vy, a: 0, fuel, tank: fuel, input: 0, landed: false, why: '', log: []
    };
}

// 地形の高さ（y）
export function groundAt(stage, x) {
    const points = STAGES[stage].ground;
    const at = clamp(x, points[0][0], points.at(-1)[0]);
    let i = 1;
    while (points[i][0] < at) i++;
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    return y0 + (y1 - y0) * (at - x0) / (x1 - x0);
}

export const padY = (stage) => groundAt(stage, STAGES[stage].pad[0]);
// 風は、ゆっくり強くなったり弱くなったりする
export const windAt = (state) => STAGES[state.stage].wind * (1 + 0.4 * sin(state.frame / FPS * 1.6 + state.gust));

// 船の点を、盤の座標に直す
export function shipPoint(state, x, y) {
    const c = cos(state.a);
    const s = sin(state.a);
    return { x: state.x + x * c - y * s, y: state.y + x * s + y * c };
}

// 降りるときの3つの条件
export function checks(state) {
    const rule = RULES[state.level];
    const tilt = Math.abs(state.a) * 180 / Math.PI;
    return [
        { name: '下', value: Math.max(0, state.vy), limit: rule.down, ok: state.vy <= rule.down },
        { name: '横', value: Math.abs(state.vx), limit: rule.side, ok: Math.abs(state.vx) <= rule.side },
        { name: '傾き', value: tilt, limit: rule.tilt, ok: tilt <= rule.tilt }
    ];
}

// 降りた瞬間の速さと傾き（超えた値は切り上げて、許される値と同じに見えないようにする）
export function touchdownRows(state) {
    return checks(state).map((c) => {
        const unit = c.name === '傾き' ? '°' : '';
        const value = c.ok ? Math.round(c.value) : Math.ceil(c.value);
        return [c.name === '傾き' ? '傾き' : `${c.name}の速さ`, `${value}${unit}（${c.limit}${unit}まで）`];
    });
}

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || command?.type !== 'input') return false;
    const { bits } = command;
    if (!Number.isInteger(bits) || bits < 0 || bits > 7 || bits === state.input) return false;
    state.input = bits;
    state.log.push([state.frame, bits]);
    if (bits && !state.started) {
        state.started = true;
        emit?.({ type: 'start' });
    }
    return true;
}

function touch(state, emit) {
    const hits = [[-FOOT.x, FOOT.y], [FOOT.x, FOOT.y], [0, -11], [-10, 0], [10, 0]].map(([x, y]) => shipPoint(state, x, y));
    if (!hits.some(p => p.y >= groundAt(state.stage, p.x))) return;
    const [left, right] = STAGES[state.stage].pad;
    const feet = hits.slice(0, 2);
    const onPad = feet.every(p => p.x >= left && p.x <= right) && Math.abs(state.y - padY(state.stage)) < 30;
    const bad = checks(state).find(c => !c.ok);
    state.landed = onPad && !bad;
    state.why = state.landed ? '' : !onPad ? '平らな場所を外れた' : bad.name === '傾き' ? '傾きすぎ' : `${bad.name}の速さが速すぎ`;
    state.phase = 'over';
    state.input = 0;
    emit?.({ type: 'over', landed: state.landed });
}

export function step(state, emit) {
    if (state.phase !== 'play' || !state.started) return;
    state.frame++;
    const rule = RULES[state.level];
    const { g } = STAGES[state.stage];
    const dt = 1 / FPS;
    const turn = (state.input & 2 ? 1 : 0) - (state.input & 1 ? 1 : 0);
    if (turn) state.a = clamp(state.a + turn * TURN * dt, -Math.PI / 2, Math.PI / 2);
    else if (rule.level) state.a -= clamp(state.a, -rule.level * dt, rule.level * dt);
    if (state.input & 4 && state.fuel > 0) {
        state.fuel = Math.max(0, state.fuel - dt);
        state.vx += sin(state.a) * g * THRUST * dt;
        state.vy -= cos(state.a) * g * THRUST * dt;
        if (state.fuel === 0) emit?.({ type: 'empty' });
    }
    state.vy += g * dt;
    state.vx += windAt(state) * dt;
    state.x += state.vx * dt;
    state.y += state.vy * dt;
    if (state.x < 12 || state.x > W - 12) {
        state.x = clamp(state.x, 12, W - 12);
        state.vx = 0;
    }
    if (state.y < 14) {
        state.y = 14;
        state.vy = Math.max(0, state.vy);
    }
    touch(state, emit);
}

export const fuelPercent = (state) => Math.round(state.fuel / state.tank * 100);
export const outcomeOf = (state) => ({ score: state.landed ? fuelPercent(state) : 0, won: state.landed });

export function replay({ level, seed, stage }, log, frames) {
    const state = createGame({ level, seed, stage });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) applyCommand(state, { type: 'input', bits: log[at++][1] });
        if (state.frame >= frames || state.phase !== 'play' || !state.started) return state;
        step(state);
    }
}

export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || !STAGES[saved.stage]) return null;
    if (![saved.x, saved.y, saved.vx, saved.vy, saved.a, saved.fuel, saved.tank, saved.frame, saved.gust, saved.input].every(Number.isFinite)) return null;
    if (!Array.isArray(saved.log)) return null;
    return JSON.parse(JSON.stringify(saved));
}
