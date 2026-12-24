/**
 * 腕で景品をつかんで落とし口へ運ぶゲームのルール（DOM に触れない）
 *
 * 台は x（横）0〜100、y（奥行き）0〜80。落とし口は左手前。時間は 60 分の 1 秒の固定の刻みで、動いている間だけ進む
 * つかむ強さと滑りは、腕の位置と景品の重心だけで決まる（運は使わない。seed は景品の置き方だけに使う）
 * 操作は press（押し始め）・release（離す）・stop（一時停止で止める）。[操作, 刻み] で記録して再現する
 */

import { createRandom, shuffle } from './random.js';

export const FPS = 60;
export const FIELD = { w: 100, d: 80, top: 42 };
export const CHUTE = 24;                 // 落とし口は x, y がこれより小さい範囲
export const HOME = { x: 5, y: 5 };
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const RULES = {
    easy: { coins: 8, grip: 7, target: 100 },
    normal: { coins: 7, grip: 5.6, target: 130 },
    strong: { coins: 6, grip: 4.6, target: 100 }
};
export const KINDS = {
    candy: { name: 'あめの袋', r: 6, h: 6, weight: 2, points: 10, color: '#f27fb2' },
    ball: { name: 'ボール', r: 8, h: 14, weight: 3, points: 25, color: '#4fb3e8' },
    bear: { name: 'くまのぬいぐるみ', r: 9, h: 13, weight: 4, points: 40, color: '#c9914f' },
    box: { name: '大きな箱', r: 9, h: 12, weight: 5.5, points: 60, color: '#8ed081' },
    star: { name: '金の星', r: 5.5, h: 7, weight: 6, points: 80, color: '#ffd23f' }
};
const DECK = ['candy', 'candy', 'ball', 'ball', 'bear', 'bear', 'box', 'box', 'star'];
const MOVE = 0.5;
const LIFT = 0.7;
const CARRY = 0.55;
const CLOSE_TICKS = 30;
const OPEN_TICKS = 40;

export const normalizeLevel = (value) => (LEVELS.includes(value) ? value : 'normal');
const round = (value) => Math.round(value * 1000) / 1000 || 0;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const inChute = (x, y) => x < CHUTE && y < CHUTE;

export function placePrizes(seed) {
    const rand = createRandom(seed);
    const prizes = [];
    for (const kind of shuffle([...DECK], rand)) {
        const { r } = KINDS[kind];
        for (let i = 0; i < 400; i++) {
            const x = round(r + rand() * (FIELD.w - r * 2));
            const y = round(r + rand() * (FIELD.d - r * 2));
            if (x - r < CHUTE && y - r < CHUTE) continue;
            if (prizes.some((p) => Math.hypot(p.x - x, p.y - y) < KINDS[p.kind].r + r)) continue;
            // 重心は中心からずれる（絵の頭や、おもりの向き）
            const angle = rand() * Math.PI * 2;
            const lean = r * (0.15 + rand() * 0.25);
            prizes.push({ id: prizes.length, kind, x, y, ox: round(Math.cos(angle) * lean), oy: round(Math.sin(angle) * lean), z: 0 });
            break;
        }
    }
    return prizes;
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const difficulty = normalizeLevel(level);
    return {
        level: difficulty, seed: seed >>> 0, phase: 'play', tick: 0, sub: 'readyx', held: false, wait: 0,
        claw: { x: HOME.x, y: HOME.y, z: FIELD.top, open: 1 },
        coins: RULES[difficulty].coins, score: 0, got: [], prizes: placePrizes(seed >>> 0), carry: null, log: []
    };
}

// 時間が進む状態か
export const busy = (state) => state.phase === 'play' && (['down', 'close', 'up', 'back', 'open'].includes(state.sub) || state.held);

export function applyCommand(state, command, onEvent = () => {}) {
    if (state.phase !== 'play') return false;
    const type = command?.type;
    const { sub } = state;
    if (type === 'press' && !state.held && ['readyx', 'x', 'readyy', 'y'].includes(sub)) {
        if (sub === 'readyx') {
            state.sub = 'x';
            state.coins -= 1;
            onEvent({ type: 'coin' });
        }
        if (sub === 'readyy') state.sub = 'y';
        state.held = true;
    } else if (type === 'release' && state.held) {
        state.held = false;
        state.sub = sub === 'x' ? 'readyy' : 'down';
        onEvent({ type: state.sub === 'down' ? 'drop' : 'stop' });
    } else if (type === 'stop' && state.held) {
        state.held = false;
    } else {
        return false;
    }
    state.log.push([type, state.tick]);
    return true;
}

// 腕が下りた所でつかむ景品と、持ちこたえられる割合（1 以上なら落とし口まで運べる）
export function gripAt(state, x, y) {
    let best = null;
    for (const prize of state.prizes) {
        const { r, weight } = KINDS[prize.kind];
        const offset = Math.hypot(prize.x + prize.ox - x, prize.y + prize.oy - y);
        if (offset >= r || (best && offset >= best.offset)) continue;
        best = { prize, offset, ratio: RULES[state.level].grip * (1 - 0.75 * offset / r) / weight };
    }
    return best;
}

function close(state, onEvent) {
    const { x, y } = state.claw;
    const found = gripAt(state, x, y);
    if (!found) {
        // ふちに当たった景品は、少し押される
        for (const prize of state.prizes) {
            const { r } = KINDS[prize.kind];
            const d = Math.hypot(prize.x - x, prize.y - y);
            if (d > 0 && d < r + 4) {
                push(prize, (prize.x - x) / d * 4, (prize.y - y) / d * 4);
                onEvent({ type: 'nudge' });
            }
        }
        settle(state, null, onEvent);
        return;
    }
    const { prize, ratio } = found;
    if (ratio < 0.4) {
        // 持ち上がらず、腕の方へ少し引きずられる
        push(prize, (x - prize.x - prize.ox) * 0.5, (y - prize.y - prize.oy) * 0.5);
        settle(state, prize, onEvent);
        onEvent({ type: 'heavy', kind: prize.kind });
        return;
    }
    const length = Math.hypot(state.claw.x - HOME.x, state.claw.y - HOME.y);
    state.carry = {
        id: prize.id, dx: round(prize.x - x), dy: round(prize.y - y),
        // 運べる道のり（落とし口まで持てるなら null）
        left: ratio >= 1 ? null : round(length * clamp((ratio - 0.4) / 0.6, 0, 1))
    };
    onEvent({ type: 'grab', kind: prize.kind });
}

function push(prize, dx, dy) {
    const { r } = KINDS[prize.kind];
    prize.x = round(clamp(prize.x + dx, r, FIELD.w - r));
    prize.y = round(clamp(prize.y + dy, r, FIELD.d - r));
}

// 重なりを押し分けて、落とし口に入った景品を取る
function settle(state, moved, onEvent) {
    for (let i = 0; i < 4; i++) {
        for (const a of state.prizes) {
            for (const b of state.prizes) {
                if (a === b || b === moved) continue;
                const need = KINDS[a.kind].r + KINDS[b.kind].r;
                const d = Math.hypot(b.x - a.x, b.y - a.y);
                if (d >= need - 0.01) continue;
                const nx = d ? (b.x - a.x) / d : 1;
                const ny = d ? (b.y - a.y) / d : 0;
                push(b, nx * (need - d), ny * (need - d));
            }
        }
    }
    for (const prize of [...state.prizes]) {
        if (!inChute(prize.x, prize.y)) continue;
        state.prizes.splice(state.prizes.indexOf(prize), 1);
        state.got.push(prize.kind);
        state.score += KINDS[prize.kind].points;
        onEvent({ type: 'got', kind: prize.kind });
    }
}

const carried = (state) => state.carry && state.prizes.find((p) => p.id === state.carry.id);

function release(state, onEvent, slipped) {
    const prize = carried(state);
    state.carry = null;
    if (!prize) return;
    prize.z = 0;
    settle(state, prize, onEvent);
    if (slipped) onEvent({ type: 'slip', kind: prize.kind });
}

function follow(state) {
    const prize = carried(state);
    if (!prize) return;
    const { claw, carry } = state;
    prize.x = round(claw.x + carry.dx);
    prize.y = round(claw.y + carry.dy);
    prize.z = round(Math.max(0, claw.z - KINDS[prize.kind].h));
}

function endTurn(state, onEvent) {
    state.sub = 'readyx';
    if (state.coins > 0 && state.prizes.length) return;
    state.phase = 'over';
    onEvent({ type: 'over' });
}

export function step(state, onEvent = () => {}) {
    if (!busy(state)) return;
    state.tick += 1;
    const { claw } = state;
    if (state.sub === 'x') claw.x = round(Math.min(FIELD.w - 4, claw.x + MOVE));
    else if (state.sub === 'y') claw.y = round(Math.min(FIELD.d - 4, claw.y + MOVE));
    else if (state.sub === 'down') {
        // 景品があれば、その上で止まる
        const under = state.prizes.reduce((top, p) => (Math.hypot(p.x - claw.x, p.y - claw.y) < KINDS[p.kind].r ? Math.max(top, KINDS[p.kind].h * 0.5) : top), 0);
        claw.z = round(Math.max(under, claw.z - LIFT));
        if (claw.z <= under) { state.sub = 'close'; state.wait = CLOSE_TICKS; }
    } else if (state.sub === 'close') {
        state.wait -= 1;
        claw.open = round(state.wait / CLOSE_TICKS);
        if (state.wait <= 0) { close(state, onEvent); state.sub = 'up'; }
    } else if (state.sub === 'up') {
        claw.z = round(Math.min(FIELD.top, claw.z + LIFT));
        follow(state);
        if (claw.z >= FIELD.top) state.sub = 'back';
    } else if (state.sub === 'back') {
        const dx = HOME.x - claw.x;
        const dy = HOME.y - claw.y;
        const d = Math.hypot(dx, dy);
        const go = Math.min(CARRY, d);
        if (d > 0) {
            claw.x = round(claw.x + dx / d * go);
            claw.y = round(claw.y + dy / d * go);
        }
        follow(state);
        if (state.carry && state.carry.left !== null) {
            state.carry.left = round(state.carry.left - go);
            if (state.carry.left <= 0) release(state, onEvent, true);
        }
        if (d <= CARRY) { state.sub = 'open'; state.wait = OPEN_TICKS; }
    } else if (state.sub === 'open') {
        state.wait -= 1;
        claw.open = 1;
        if (state.wait === OPEN_TICKS - 10) release(state, onEvent, false);
        if (state.wait <= 0) endTurn(state, onEvent);
    }
}

export const outcomeOf = (state) => ({ score: state.score, won: state.score >= RULES[state.level].target });

export function replay(options, log) {
    const state = createGame(options);
    for (const [type, tick] of log) {
        while (state.tick < tick && busy(state)) step(state);
        if (state.tick !== tick || !applyCommand(state, { type })) throw new Error('記録を再現できません');
    }
    return state;
}

export function restore(saved) {
    if (!saved || !LEVELS.includes(saved.level) || !Array.isArray(saved.prizes) || !Array.isArray(saved.log) || !saved.claw || saved.phase !== 'play') return null;
    const state = structuredClone(saved);
    if (state.held) applyCommand(state, { type: 'stop' });
    return state;
}
