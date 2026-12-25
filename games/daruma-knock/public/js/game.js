/**
 * だるま打ちのルール（DOM に触れない）
 *
 * だるまの下の段を、槌で1段ずつたたいて抜く。時間は 60 分の 1 秒の固定の刻み
 * - 塔は左右に揺れている。押すと強さがたまり（上がって下がる）、離すとたたく
 * - 強さが段の「ちょうど」に入れば抜ける。弱いと抜けず、強すぎると抜けるが大きく傾く
 * - 離したときの塔の傾き（傾き＋揺れ）が、そのまま次の傾きに加わる。真っすぐな瞬間に打つと崩れない
 * 操作は press・release・stop（一時停止で、ためた強さを捨てる）。[操作, 刻み] で記録して再現する
 */
import { createRandom } from './random.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const RULES = {
    easy: { blocks: 5, window: 0.17, swing: 0.38, period: 150, charge: 80, spare: 5 },
    normal: { blocks: 7, window: 0.12, swing: 0.52, period: 120, charge: 64, spare: 4 },
    strong: { blocks: 9, window: 0.08, swing: 0.64, period: 96, charge: 50, spare: 3 }
};
export const HIT_TICKS = 30;
export const END_TICKS = 60;

export const normalizeLevel = (value) => (LEVELS.includes(value) ? value : 'normal');
const round = (v) => Math.round(v * 10000) / 10000 || 0;

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const difficulty = normalizeLevel(level);
    const rule = RULES[difficulty];
    const random = createRandom(seed >>> 0);
    return {
        level: difficulty, seed: seed >>> 0, phase: 'play', sub: 'aim', tick: 0, held: false, charged: 0, wait: 0,
        // 段ごとの、ちょうどよい強さ（下の段から）
        blocks: Array.from({ length: rule.blocks }, () => round(0.28 + random() * 0.56)),
        next: 0, tilt: 0, swings: rule.blocks + rule.spare, score: 0, perfect: 0, won: false, last: null, log: []
    };
}

// 塔の傾き（±1 を超えると崩れる）。打つ瞬間の値がきく
export function leanOf(state) {
    const { swing, period } = RULES[state.level];
    return round(state.tilt + swing * Math.sin((state.tick / period) * Math.PI * 2));
}

// ためている強さ：0 → 1 → 0 を繰り返す
export function powerOf(state) {
    if (!state.held) return 0;
    const { charge } = RULES[state.level];
    const k = state.charged % (charge * 2);
    return round(k <= charge ? k / charge : 2 - k / charge);
}

export const busy = (state) => state.phase === 'play';

function strike(state, onEvent) {
    const rule = RULES[state.level];
    const power = powerOf(state);
    const lean = leanOf(state);
    const need = state.blocks[state.next];
    const miss = power - need;
    const side = lean < 0 ? -1 : 1;
    state.held = false;
    state.swings -= 1;
    let kind;
    let tilt = lean * 0.9 + side * 0.05;
    if (miss < -rule.window) {
        kind = 'weak';
        tilt += side * 0.12;
    } else if (miss > rule.window) {
        kind = 'hard';
        tilt += side * (0.15 + (miss - rule.window) * 1.4);
    } else {
        const timing = Math.abs(lean) < 0.15;
        kind = timing && Math.abs(miss) < rule.window / 2 ? 'perfect' : 'clean';
        tilt += side * Math.abs(miss) * 0.2;
        if (kind === 'perfect') {
            tilt *= 0.5;
            state.perfect += 1;
        }
    }
    state.tilt = round(tilt);
    if (kind !== 'weak') {
        state.next += 1;
        state.score += 100 + Math.round(Math.max(0, 1 - Math.abs(miss) / rule.window) * 50)
            + Math.round(Math.max(0, 1 - Math.abs(lean)) * 50) + (kind === 'perfect' ? 100 : 0);
    }
    state.last = { kind, power, lean };
    state.sub = 'hit';
    state.wait = HIT_TICKS;
    onEvent({ type: kind });
}

export function applyCommand(state, command, onEvent = () => {}) {
    if (state.phase !== 'play') return false;
    const type = command?.type;
    if (type === 'press' && state.sub === 'aim' && !state.held) {
        state.held = true;
        state.charged = 0;
    } else if (type === 'release' && state.held) {
        strike(state, onEvent);
    } else if (type === 'stop' && state.held) {
        state.held = false;
        state.charged = 0;
    } else {
        return false;
    }
    state.log.push([type, state.tick]);
    return true;
}

export function step(state, onEvent = () => {}) {
    if (!busy(state)) return;
    state.tick += 1;
    if (state.held) state.charged += 1;
    if (state.sub === 'aim') return;
    state.wait -= 1;
    if (state.wait > 0) return;
    if (state.sub === 'hit') {
        const rule = RULES[state.level];
        if (Math.abs(state.tilt) >= 1) {
            state.sub = 'fall';
            state.wait = END_TICKS;
            onEvent({ type: 'fall' });
        } else if (state.next >= rule.blocks) {
            state.sub = 'land';
            state.wait = END_TICKS;
            state.won = true;
            state.score += 500 + state.swings * 100;
            onEvent({ type: 'land' });
        } else if (state.swings <= 0) {
            state.phase = 'over';
            onEvent({ type: 'out' });
        } else {
            state.sub = 'aim';
        }
        return;
    }
    state.phase = 'over';
}

export const outcomeOf = (state) => ({ score: state.score, won: state.won });

export function replay(options, log) {
    const state = createGame(options);
    for (const [type, tick] of log) {
        while (state.tick < tick && busy(state)) step(state);
        if (state.tick !== tick || !applyCommand(state, { type })) throw new Error('記録を再現できません');
    }
    return state;
}

export function restore(saved) {
    if (!saved || !LEVELS.includes(saved.level) || !Array.isArray(saved.blocks) || !Array.isArray(saved.log) || saved.phase !== 'play') return null;
    const state = structuredClone(saved);
    if (state.held) applyCommand(state, { type: 'stop' });
    return state;
}
