/**
 * アーチェリーのルール（DOM に触れない）。乱数は state.rng に持つ
 * 盤の座標は 360×460。的の中心は CENTER
 * 操作（applyCommand）：{ type: 'shoot', x, y, t }
 *   x・y：照準（指で動かした位置） / t：引いていた刻みの数（照準のゆれは t で決まる）
 */

import { nextRandom } from './random.js';
import { cpuShot, normalizeLevel, CPU_LEVELS } from './cpu-player.js';
import { CPU_LEVEL_LABELS } from './cpu-levels.js';

export const FPS = 60;
export const W = 360;
export const H = 460;
export const CENTER = { x: 180, y: 190 };
export const LEVELS = CPU_LEVELS;
export const LEVEL_LABELS = CPU_LEVEL_LABELS;
export const ARROWS = 3;            // 1つの距離で射る本数
export const DISTANCES = [
    { meters: 30, radius: 120, drop: 24, wind: 6 },
    { meters: 50, radius: 94, drop: 48, wind: 8.5 },
    { meters: 70, radius: 74, drop: 76, wind: 11 }
];
export const TOTAL = ARROWS * DISTANCES.length;
export const MAX_EXTRA = 5;         // 同点のときの勝ちの1本は、ここまで
export const MIN_DRAW = 18;         // これより短く放しても射らない
// wind：風の強さの上限（m/s） / sway：照準のゆれ（px） / guide：印（'all'＝風と落ち、'drop'＝落ちだけ、null＝なし）
export const RULES = {
    easy: { wind: 3, sway: 4, guide: 'all' },
    normal: { wind: 5, sway: 8, guide: 'drop' },
    strong: { wind: 7, sway: 12, guide: null }
};
export { normalizeLevel };

export const distanceOf = (index) => DISTANCES[Math.min(DISTANCES.length - 1, Math.floor(index / ARROWS))];

function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

// 1本分の風と、照準のゆれの出だし。next は [0, 1) の乱数
// 丸めた 0 が -0 になることがある（送ると 0 に変わり、作り直した局面と食い違う）ので、0 を足してそろえる
export function conditions(level, next) {
    const max = RULES[level].wind;
    const wind = {
        x: Math.round((next() * 2 - 1) * max * 10) / 10 + 0,
        y: Math.round((next() * 2 - 1) * max * 3) / 10 + 0
    };
    return { wind, phases: [next() * Math.PI * 2, next() * Math.PI * 2] };
}

function prepare(state) {
    Object.assign(state, conditions(state.level, () => random(state)));
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const state = { version: 1, level: normalizeLevel(level), seed: seed >>> 0, rng: seed >>> 0, phase: 'play', shots: [], log: [] };
    prepare(state);
    return state;
}

// 引いている t 刻み目の、照準のゆれ。4秒を超えると大きくなる
export function swayAt(state, t) {
    const grow = 1 + Math.min(1, Math.max(0, t - 4 * FPS) / (4 * FPS));
    const a = RULES[state.level].sway * grow;
    return { x: a * Math.sin(t * 0.055 + state.phases[0]), y: a * 0.8 * Math.sin(t * 0.087 + state.phases[1]) };
}

export function driftOf(state) {
    const d = distanceOf(state.shots.length);
    return { x: state.wind.x * d.wind, y: state.wind.y * d.wind };
}

// 中心からの差から点（0〜10）
export function scoreOf(x, y, radius) {
    const d = Math.hypot(x, y);
    return d > radius ? 0 : Math.min(10, 10 - Math.floor(d / (radius / 10)));
}

export const totalOf = (state, who) => state.shots.slice(0, TOTAL).reduce((n, s) => n + s[who].score, 0);

// 勝ちが決まったら 'you' / 'cpu' / 'draw'、まだなら null
export function judge(state) {
    if (state.shots.length < TOTAL) return null;
    const you = totalOf(state, 'you');
    const cpu = totalOf(state, 'cpu');
    if (you !== cpu) return you > cpu ? 'you' : 'cpu';
    const last = state.shots.length > TOTAL ? state.shots.at(-1) : null;
    if (last && last.you.d !== last.cpu.d) return last.you.d < last.cpu.d ? 'you' : 'cpu';
    return state.shots.length >= TOTAL + MAX_EXTRA ? 'draw' : null;
}

export function arrowAt(x, y, radius) {
    return { x: x + 0, y: y + 0, d: Math.round(Math.hypot(x, y) * 10) / 10, score: scoreOf(x, y, radius) };
}

export const validShot = ({ x, y, t }) => [x, y, t].every(Number.isInteger)
    && x >= 0 && x <= W && y >= 0 && y <= H && t >= MIN_DRAW && t <= 100000;

// 照準と引いた長さから、当たる所を決める（state は level・wind・phases・shots を使う）
export function landing(state, { x, y, t }) {
    const distance = distanceOf(state.shots.length);
    const drift = driftOf(state);
    const sway = swayAt(state, t);
    return arrowAt(
        Math.round(x + sway.x + drift.x - CENTER.x),
        Math.round(y + sway.y + drift.y + distance.drop - CENTER.y),
        distance.radius
    );
}

export function applyCommand(state, command) {
    if (command?.type !== 'shoot' || state.phase !== 'play') return false;
    const { x, y, t } = command;
    if (!validShot(command)) return false;
    const distance = distanceOf(state.shots.length);
    const drift = driftOf(state);
    const you = landing(state, command);
    const other = cpuShot(state.level, { drift, drop: distance.drop, radius: distance.radius }, () => random(state));
    state.shots.push({ you, cpu: arrowAt(other.x, other.y, distance.radius), wind: { ...state.wind } });
    state.log.push([x, y, t]);
    if (judge(state)) state.phase = 'over';
    else prepare(state);
    return true;
}

export const outcomeOf = (state) => ({ score: totalOf(state, 'you'), won: judge(state) === 'you', draw: judge(state) === 'draw' });

export function replay({ level, seed }, log) {
    const state = createGame({ level, seed });
    for (const [x, y, t] of log) applyCommand(state, { type: 'shoot', x, y, t });
    return state;
}

// 保存は、射った記録から作り直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || !LEVELS.includes(saved.level) || !Number.isFinite(saved.seed)) return null;
    if (!Array.isArray(saved.log) || !saved.log.every(Array.isArray)) return null;
    const state = replay(saved, saved.log);
    return state.phase === 'play' && state.log.length === saved.log.length ? state : null;
}
