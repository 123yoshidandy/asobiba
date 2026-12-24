/**
 * もぐらたたきのルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。乱数は state.rng に持つ
 * 操作（applyCommand）：{ type: 'hit', hole }（0〜8）
 */

import { nextRandom } from './random.js';

export const FPS = 60;
export const HOLES = 9;
export const DURATION = 45 * FPS;
export const BONK_FRAMES = 14;
export const LOCK_FRAMES = 18;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// gap：出てくる間隔 / stay：出ている時間 / max：同時に出る数 / decoy：ひよこの割合 / twin：2匹同時に出る割合
export const RULES = {
    easy: { gap: 54, stay: 105, max: 3, decoy: 0.1, twin: 0.1, quota: 400 },
    normal: { gap: 36, stay: 66, max: 4, decoy: 0.2, twin: 0.3, quota: 900 },
    strong: { gap: 28, stay: 46, max: 5, decoy: 0.25, twin: 0.45, quota: 1500 }
};

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');

export function createGame({ level = 'normal', seed = 1 } = {}) {
    return {
        version: 1, level: normalizeLevel(level), seed: seed >>> 0, rng: seed >>> 0, phase: 'play', frame: 0,
        score: 0, combo: 0, hits: 0, misses: 0, wait: 40,
        holes: Array(HOLES).fill(null), locks: Array(HOLES).fill(0), log: []
    };
}

function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

function spawn(state, emit) {
    const rule = RULES[state.level];
    const up = state.holes.filter(Boolean).length;
    const free = state.holes.map((h, i) => (h || state.locks[i] ? -1 : i)).filter(i => i >= 0);
    if (up >= rule.max || !free.length) return;
    const hole = free[Math.floor(random(state) * free.length)];
    const roll = random(state);
    const type = roll < rule.decoy ? 'chick' : roll < rule.decoy + 0.07 ? 'gold' : 'mole';
    state.holes[hole] = { type, left: Math.round(rule.stay * (type === 'gold' ? 0.7 : 1)), hit: false };
    emit?.({ type: 'spawn', hole });
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    for (let i = 0; i < HOLES; i++) {
        if (state.locks[i] > 0) state.locks[i]--;
        const h = state.holes[i];
        if (h && --h.left <= 0) state.holes[i] = null;
    }
    if (--state.wait <= 0 && state.frame < DURATION - 30) {
        const rule = RULES[state.level];
        spawn(state, emit);
        if (random(state) < rule.twin) spawn(state, emit);
        state.wait = Math.round(rule.gap * (0.7 + random(state) * 0.6));
    }
    if (state.frame >= DURATION) {
        state.phase = 'over';
        state.holes.fill(null);
        emit?.({ type: 'over' });
    }
}

export function applyCommand(state, command, emit) {
    const hole = command?.hole;
    if (command?.type !== 'hit' || state.phase !== 'play') return false;
    if (!Number.isInteger(hole) || hole < 0 || hole >= HOLES || state.locks[hole]) return false;
    const h = state.holes[hole];
    if (h?.hit) return false;
    state.log.push([state.frame, hole]);
    if (!h) {
        state.combo = 0;
        state.locks[hole] = LOCK_FRAMES;
        emit?.({ type: 'empty', hole });
        return true;
    }
    let points;
    if (h.type === 'chick') {
        points = -Math.min(30, state.score);
        state.combo = 0;
        state.misses++;
    } else {
        points = (h.type === 'gold' ? 50 : 10) + Math.min(10, state.combo);
        state.combo++;
        state.hits++;
    }
    state.score += points;
    h.hit = true;
    h.left = BONK_FRAMES;
    emit?.({ type: 'hit', hole, kind: h.type, points });
    return true;
}

export const outcomeOf = (state) => ({ score: state.score, won: state.score >= RULES[state.level].quota });

// 記録（[刻み, 穴] の並び）を、同じ刻みで入れ直す
export function replay({ level, seed }, log, frames) {
    const state = createGame({ level, seed });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) applyCommand(state, { type: 'hit', hole: log[at++][1] });
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (!Array.isArray(saved.holes) || saved.holes.length !== HOLES || !Array.isArray(saved.locks) || !Array.isArray(saved.log)) return null;
    if (![saved.rng, saved.frame, saved.score, saved.wait].every(Number.isFinite)) return null;
    return JSON.parse(JSON.stringify(saved));
}
