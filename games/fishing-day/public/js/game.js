/**
 * 釣りびよりのルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。乱数は state.rng に持つ
 * 流れ（state.step）：aim（場所を選ぶ）→ wait（当たりを待つ）→ bite（合わせる）→ fight（やりとり）→ result → aim
 * 操作（applyCommand）：
 *   { type: 'cast', spot }  投げる        { type: 'hook' }  合わせる
 *   { type: 'hold', mode }  'reel'（巻く）・'loose'（ゆるめる）・'none'（手を離す）
 *   { type: 'next' }        次の投げへ
 */

import { nextRandom } from './random.js';
import { FISH, SPOTS, fishOf } from './fish.js';

export const FPS = 60;
export const CASTS = 8;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// window：合わせられる時間 / snap：切れるまで赤に居られる時間 / slack：逃げるまで青に居られる時間 / power：引きの倍率
export const RULES = {
    easy: { window: 110, snap: 50, slack: 200, power: 0.82, quota: 1200 },
    normal: { window: 70, snap: 24, slack: 130, power: 1.12, quota: 1900 },
    strong: { window: 46, snap: 18, slack: 90, power: 1.2, quota: 2000 }
};
export const RED = 90;       // これより上の張りが続くと切れる
export const BLUE = 12;      // これより下の張りが続くと逃げる
export const MAX_LINE = 30;  // 糸の長さ（m）

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');

export function createGame({ level = 'normal', seed = 1 } = {}) {
    return {
        version: 1, level: normalizeLevel(level), seed: seed >>> 0, rng: seed >>> 0, phase: 'play', step: 'aim', frame: 0,
        casts: 0, score: 0, spot: 0, hooked: null, timer: 0, nibbles: [], mode: 'none',
        tension: 0, line: 0, stamina: 1, over: 0, under: 0, pull: 0, seg: { left: 0, value: 0.3 }, result: null, catches: [], log: []
    };
}

function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

const between = (state, a, b) => Math.round(a + random(state) * (b - a));

function chooseFish(state, spot) {
    const list = FISH.filter(fish => fish.spots[spot]);
    let rest = random(state) * list.reduce((sum, fish) => sum + fish.spots[spot], 0);
    const fish = list.find(one => (rest -= one.spots[spot]) < 0) ?? list[list.length - 1];
    const grow = random(state) ** 1.5;
    const [min, max] = fish.size;
    const size = Math.round((min + (max - min) * grow) * 10) / 10;
    return { id: fish.id, size, points: Math.round(fish.points * (0.7 + 0.7 * grow) / 10) * 10 };
}

// 当たりまでの時間と、その前のつつき（残りの刻み）
function startWait(state) {
    state.step = 'wait';
    state.timer = between(state, 2.2 * FPS, 6 * FPS);
    const count = between(state, 0, 2);
    state.nibbles = Array.from({ length: count }, (_, i) => Math.round(state.timer * (i + 1) / (count + 1)));
}

function finish(state, kind, emit) {
    const fish = state.hooked;
    state.result = { kind, id: fish.id, size: fish.size, points: kind === 'catch' ? fish.points : 0 };
    if (kind === 'catch') {
        state.score += fish.points;
        state.catches.push({ id: fish.id, size: fish.size, points: fish.points });
    }
    state.step = 'result';
    state.mode = 'none';
    state.casts++;
    emit?.({ type: kind, fish: state.result });
}

// 引き方ごとの力（0〜1）。t はかけてからの秒数
export function pullAt(pattern, t, seg) {
    switch (pattern) {
        case 'jerk': return t % 0.9 < 0.4 ? 0.75 : 0.15;
        case 'wave': return 0.48 + 0.38 * Math.sin(t * Math.PI * 2 / 5);
        case 'burst': return t % 4.2 > 2.8 ? 0.95 : 0.2;
        case 'random': return seg;
        case 'dive': return Math.min(1, 0.15 + (t % 4.5) / 3.6);
        case 'heavy': return 0.66 + 0.1 * Math.sin(t * 2);
        case 'late': return t < 4 ? 0.25 : t % 3.4 < 1.5 ? 1 : 0.35;
        default: return 0.32 + 0.12 * Math.sin(t * 1.7);
    }
}

function fight(state, emit) {
    const rule = RULES[state.level];
    const fish = fishOf(state.hooked.id);
    state.timer++;
    if (--state.seg.left <= 0) state.seg = { left: between(state, 0.5 * FPS, 1.6 * FPS), value: 0.15 + random(state) * 0.8 };
    // 弱ってくると、引きも弱くなる
    const power = fish.power * rule.power * (0.55 + 0.45 * state.stamina);
    const p = Math.min(1.1, pullAt(fish.pattern, state.timer / FPS, state.seg.value) * power);
    state.pull = p;
    const [target, rate] = state.mode === 'reel' ? [52 + 70 * p, 4] : state.mode === 'loose' ? [3 + 30 * p, 4.5] : [24 + 52 * p, 3];
    state.tension = Math.max(0, Math.min(100, state.tension + (target - state.tension) * rate / FPS));
    const move = state.mode === 'reel' ? -2.4 * (1 - 0.85 * Math.min(1, p)) : state.mode === 'loose' ? 0.3 + 2.2 * p : 1.4 * Math.max(0, p - 0.35);
    state.line = Math.max(0, state.line + move / FPS);
    if (state.tension > BLUE && state.tension < RED) state.stamina = Math.max(0, state.stamina - 1 / (FPS * 16 * fish.power));
    state.over = state.tension >= RED ? state.over + 1 : Math.max(0, state.over - 1);
    state.under = state.tension <= BLUE ? state.under + 1 : Math.max(0, state.under - 2);
    if (state.over === 1) emit?.({ type: 'danger' });
    if (state.under === 30) emit?.({ type: 'slack' });
    if (state.over >= rule.snap) finish(state, 'snap', emit);
    else if (state.under >= rule.slack) finish(state, 'away', emit);
    else if (state.line >= MAX_LINE) finish(state, 'out', emit);
    else if (state.line <= 0) finish(state, 'catch', emit);
}

export function step(state, emit) {
    if (state.phase !== 'play' || state.step === 'aim' || state.step === 'result') return;
    state.frame++;
    if (state.step === 'fight') { fight(state, emit); return; }
    state.timer--;
    if (state.step === 'bite') {
        if (state.timer <= 0) finish(state, 'missed', emit);
        return;
    }
    if (state.nibbles.includes(state.timer)) emit?.({ type: 'nibble' });
    if (state.timer <= 0) {
        state.step = 'bite';
        state.timer = RULES[state.level].window;
        emit?.({ type: 'bite' });
    }
}

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || !command) return false;
    const { type } = command;
    const log = (value) => state.log.push([state.frame, type, value ?? null]);
    if (type === 'cast') {
        if (state.step !== 'aim' || !SPOTS[command.spot] || !Number.isInteger(command.spot)) return false;
        log(command.spot);
        state.spot = command.spot;
        state.hooked = chooseFish(state, command.spot);
        state.result = null;
        startWait(state);
        emit?.({ type: 'cast' });
        return true;
    }
    if (type === 'hook') {
        if (state.step === 'bite') {
            log();
            state.step = 'fight';
            state.timer = 0;
            state.tension = 45;
            state.line = SPOTS[state.spot].depth;
            state.stamina = 1;
            state.over = state.under = 0;
            state.seg = { left: 0, value: 0.3 };
            emit?.({ type: 'hook' });
            return true;
        }
        if (state.step !== 'wait') return false;
        log();
        // 早すぎる合わせ。やさしいは待ち直すだけ
        if (state.level === 'easy') {
            startWait(state);
            emit?.({ type: 'early' });
        } else finish(state, 'early', emit);
        return true;
    }
    if (type === 'hold') {
        if (state.step !== 'fight' || !['reel', 'loose', 'none'].includes(command.mode) || command.mode === state.mode) return false;
        log(command.mode);
        state.mode = command.mode;
        return true;
    }
    if (type !== 'next' || state.step !== 'result') return false;
    log();
    state.result = null;
    state.hooked = null;
    if (state.casts >= CASTS) {
        state.phase = 'over';
        emit?.({ type: 'over' });
    } else state.step = 'aim';
    return true;
}

export const outcomeOf = (state) => ({ score: state.score, won: state.score >= RULES[state.level].quota });

// 記録（[刻み, 種類, 値] の並び）を、同じ刻みで入れ直す。止まっている間の操作は、刻みが進まない
export function replay({ level, seed }, log, frames) {
    const state = createGame({ level, seed });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, type, value] = log[at++];
            applyCommand(state, { type, spot: value, mode: value });
        }
        const still = state.step === 'aim' || state.step === 'result';
        if (state.phase !== 'play' || (at >= log.length && (state.frame >= frames || still))) return state;
        if (still) return state;
        step(state);
    }
}

// 保存を読み直す。壊れた保存と、終わった回は読まない。押していたボタンは離した状態にする
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (!['aim', 'wait', 'bite', 'fight', 'result'].includes(saved.step) || !SPOTS[saved.spot]) return null;
    if (![saved.rng, saved.frame, saved.casts, saved.score, saved.timer, saved.tension, saved.line].every(Number.isFinite)) return null;
    if (!Array.isArray(saved.log) || !Array.isArray(saved.catches) || !Array.isArray(saved.nibbles)) return null;
    if (saved.step !== 'aim' && !fishOf(saved.hooked?.id)) return null;
    if (saved.step === 'result' && !saved.result) return null;
    return JSON.parse(JSON.stringify(saved));
}
