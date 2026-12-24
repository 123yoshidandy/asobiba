/**
 * いそがし食堂のルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。乱数は state.rng に持つ
 * 操作（applyCommand）：
 *   { type: 'add', dish }    お盆に1品のせる（のせた順が大事）
 *   { type: 'clear' }        お盆を空にする
 *   { type: 'serve', seat }  お盆を出す。お盆が空なら、注文を聞き直す
 */

import { nextRandom } from './random.js';

export const FPS = 60;
export const DURATION = 180 * FPS;
export const MAX_TRAY = 4;
export const LEAVE_FRAMES = 50;
export const ASK_COST = 4 * FPS;
export const WRONG_COST = 6 * FPS;
export const DISHES = ['rice', 'soup', 'fish', 'egg', 'pickle', 'tea'];
export const DISH_NAMES = { rice: 'ご飯', soup: 'みそ汁', fish: '焼き魚', egg: '卵焼き', pickle: '漬物', tea: 'お茶' };
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// seats：席の数 / kinds：品の種類 / len：注文の品数 / show：注文が見える時間 / patience：待てる時間 / gap：次の客までの間
export const RULES = {
    easy: { seats: 2, kinds: 4, len: [1, 2], show: 6 * FPS, patience: 40 * FPS, gap: 7 * FPS, quota: 7000 },
    normal: { seats: 3, kinds: 5, len: [2, 3], show: 5 * FPS, patience: 34 * FPS, gap: 5 * FPS, quota: 9000 },
    strong: { seats: 3, kinds: 6, len: [2, 4], show: 4 * FPS, patience: 27 * FPS, gap: 4 * FPS, quota: 13000 }
};

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const known = normalizeLevel(level);
    return {
        version: 1, level: known, seed: seed >>> 0, rng: seed >>> 0, phase: 'play', frame: 0,
        score: 0, streak: 0, served: 0, lost: 0, wrong: 0, wait: FPS,
        seats: Array(RULES[known].seats).fill(null), tray: [], log: []
    };
}

function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

const pick = (state, n) => Math.floor(random(state) * n);

// 品数は、はじめは少なく、時間がたつほど上の値まで出る
function makeOrder(state) {
    const { len: [min, max], kinds } = RULES[state.level];
    const top = Math.min(max, min + Math.floor((state.frame / DURATION) * (max - min + 1.5)));
    const size = min + pick(state, top - min + 1);
    return Array.from({ length: size }, () => DISHES[pick(state, kinds)]);
}

function arrive(state, emit) {
    const free = state.seats.map((s, i) => (s ? -1 : i)).filter(i => i >= 0);
    if (!free.length) return false;
    const seat = free[pick(state, free.length)];
    const rule = RULES[state.level];
    const order = makeOrder(state);
    state.seats[seat] = {
        order, show: rule.show + (order.length - rule.len[0]) * FPS, left: rule.patience, asked: false,
        face: pick(state, 4), leave: 0, mood: 'wait'
    };
    emit?.({ type: 'order', seat });
    return true;
}

function dismiss(seat, mood) {
    seat.mood = mood;
    seat.leave = LEAVE_FRAMES;
    seat.show = 0;
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    state.seats.forEach((seat, i) => {
        if (!seat) return;
        if (seat.mood !== 'wait') {
            if (--seat.leave <= 0) state.seats[i] = null;
            return;
        }
        if (seat.show > 0) seat.show--;
        if (--seat.left <= 0) {
            dismiss(seat, 'angry');
            state.lost++;
            state.streak = 0;
            emit?.({ type: 'gone', seat: i });
        }
    });
    if (state.wait > 0) state.wait--;
    // 客がひとりもいなければ、早めに次が来る
    if (!state.seats.some(Boolean)) state.wait = Math.min(state.wait, FPS);
    if (state.wait <= 0 && state.frame < DURATION - 8 * FPS && arrive(state, emit)) {
        const { gap } = RULES[state.level];
        state.wait = Math.round(gap * (0.8 + random(state) * 0.5));
        // はじめの 30 秒は、ゆっくり来る
        if (state.frame < 30 * FPS) state.wait = Math.round(state.wait * 1.6);
    }
    if (state.frame >= DURATION) {
        state.phase = 'over';
        state.tray = [];
        emit?.({ type: 'over' });
    }
}

const sameOrder = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || !command) return false;
    const { type } = command;
    if (type === 'add') {
        const at = DISHES.indexOf(command.dish);
        if (at < 0 || at >= RULES[state.level].kinds || state.tray.length >= MAX_TRAY) return false;
        state.log.push([state.frame, 'add', command.dish]);
        state.tray.push(command.dish);
        emit?.({ type: 'add', dish: command.dish });
        return true;
    }
    if (type === 'clear') {
        if (!state.tray.length) return false;
        state.log.push([state.frame, 'clear']);
        state.tray = [];
        emit?.({ type: 'clear' });
        return true;
    }
    if (type !== 'serve') return false;
    const seat = Number.isInteger(command.seat) ? state.seats[command.seat] : null;
    if (!seat || seat.mood !== 'wait') return false;
    if (!state.tray.length) {
        if (seat.show > 0 || seat.left <= ASK_COST) return false;
        state.log.push([state.frame, 'serve', command.seat]);
        seat.asked = true;
        seat.left -= ASK_COST;
        seat.show = Math.round(RULES[state.level].show * 0.7);
        emit?.({ type: 'ask', seat: command.seat });
        return true;
    }
    state.log.push([state.frame, 'serve', command.seat]);
    const ok = sameOrder(state.tray, seat.order);
    state.tray = [];
    if (!ok) {
        const lost = Math.min(30, state.score);
        state.score -= lost;
        state.streak = 0;
        state.wrong++;
        seat.left = Math.max(1, seat.left - WRONG_COST);
        emit?.({ type: 'wrong', seat: command.seat, points: -lost });
        return true;
    }
    const tip = Math.round((seat.left / RULES[state.level].patience) * 5) * 10;
    const points = seat.order.length * 100 + tip + (seat.asked ? 0 : 30) + Math.min(5, state.streak) * 10;
    state.score += points;
    state.streak++;
    state.served++;
    dismiss(seat, 'happy');
    emit?.({ type: 'served', seat: command.seat, points });
    return true;
}

export const outcomeOf = (state) => ({ score: state.score, won: state.score >= RULES[state.level].quota });

// 記録（[刻み, 種類, 値] の並び）を、同じ刻みで入れ直す
export function replay({ level, seed }, log, frames) {
    const state = createGame({ level, seed });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, type, value] = log[at++];
            applyCommand(state, type === 'add' ? { type, dish: value } : { type, seat: value });
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (!Array.isArray(saved.seats) || saved.seats.length !== RULES[saved.level].seats) return null;
    if (!Array.isArray(saved.tray) || !saved.tray.every(d => DISHES.includes(d)) || !Array.isArray(saved.log)) return null;
    if (!saved.seats.every(s => s === null || (Array.isArray(s?.order) && s.order.every(d => DISHES.includes(d)) && Number.isFinite(s.left)))) return null;
    if (![saved.rng, saved.frame, saved.score, saved.wait].every(Number.isFinite)) return null;
    return JSON.parse(JSON.stringify(saved));
}
