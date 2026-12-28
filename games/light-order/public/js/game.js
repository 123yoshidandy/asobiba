/**
 * 光った順のルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。乱数は state.rng に持つ。入力を待つ間は、刻みは進まない
 * 流れ（state.step）：ready → show（お手本）→ input（押す）→ good / miss → …
 *   CPU と勝負するときは、input のあとに add（1つ足す）→ wait → cpu（CPU の番）
 * 操作（applyCommand）：{ type: 'tap', panel }
 */

import { nextRandom } from './random.js';
import { planCpu } from './cpu-player.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const PANEL_COUNTS = [4, 5, 6];
// start：はじめの長さ / on・off：光る時間と間 / goal：ここまで覚えれば成功 / lives：まちがえられる回数
export const RULES = {
    easy: { start: 2, on: 36, off: 14, goal: 6, lives: 3 },
    normal: { start: 3, on: 27, off: 11, goal: 8, lives: 3 },
    strong: { start: 4, on: 17, off: 8, goal: 10, lives: 3 }
};
export const VS_LIVES = 2;
export const VS_MAX = 24;      // ここまで続いたら引き分け
const PAUSE = 55;
const FLASH = 16;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizePanels = (n) => (PANEL_COUNTS.includes(n) ? n : 4);

function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

export function createGame({ level = 'normal', panels = 4, reverse = false, vs = false, seed = 1 } = {}) {
    const known = normalizeLevel(level);
    const state = {
        version: 1, level: known, panels: normalizePanels(panels), reverse: Boolean(reverse), vs: Boolean(vs), seed: seed >>> 0, rng: seed >>> 0,
        phase: 'play', step: 'ready', frame: 0, timer: PAUSE, seq: [], input: 0, lit: -1, flash: 0, bad: false, turns: 0, plan: null,
        lives: vs ? VS_LIVES : RULES[known].lives, cpuLives: VS_LIVES, score: 0, won: false, draw: false, log: []
    };
    for (let i = 0; i < RULES[known].start; i++) state.seq.push(Math.floor(random(state) * state.panels));
    return state;
}

// ひとりで遊ぶときの目標の長さ（逆の順は2つ短い）
export const goalOf = ({ level, reverse }) => RULES[level].goal - (reverse ? 2 : 0);

// 押すべき順（逆の順の遊び方では、後ろから）
export const expectedOrder = (state) => (state.reverse ? [...state.seq].reverse() : [...state.seq]);

// 刻みを進める必要があるか（入力を待つ間は止まる）
export const moving = (state) => state.phase === 'play' && (state.flash > 0 || !['input', 'add'].includes(state.step));

function end(state, won, emit, draw = false) {
    state.phase = 'over';
    state.won = won;
    state.draw = draw;
    emit?.({ type: 'over' });
}

function light(state, panel, frames, emit) {
    state.lit = panel;
    state.flash = frames;
    emit?.({ type: 'light', panel });
}

function startShow(state, emit) {
    state.step = 'show';
    state.input = 0;
    state.timer = RULES[state.level].off;
    state.bad = false;
    emit?.({ type: 'show', length: state.seq.length });
}

export function step(state, emit) {
    if (!moving(state)) return;
    state.frame++;
    if (state.flash > 0 && --state.flash === 0) {
        state.lit = -1;
        state.bad = false;
    }
    if (state.step === 'input' || state.step === 'add') return;
    if (--state.timer > 0) return;
    const rule = RULES[state.level];
    if (state.step === 'ready' || (state.step === 'miss' && !state.vs)) startShow(state, emit);
    else if (state.step === 'show') {
        if (state.input < state.seq.length) {
            light(state, state.seq[state.input++], rule.on, emit);
            state.timer = rule.on + rule.off;
        } else {
            state.step = 'input';
            state.input = 0;
            emit?.({ type: 'turn' });
        }
    } else if (state.step === 'good') {
        state.seq.push(Math.floor(random(state) * state.panels));
        startShow(state, emit);
    } else if (state.step === 'miss' || state.step === 'wait') {
        state.step = 'cpu';
        state.plan = planCpu(state, expectedOrder(state));
        state.turns++;
        state.input = 0;
        state.timer = rule.off;
        emit?.({ type: 'cpu' });
    } else if (state.step === 'cpu') {
        const { taps, miss } = state.plan;
        if (state.input < taps.length) {
            const last = state.input === taps.length - 1;
            state.bad = miss && last;
            light(state, taps[state.input++], rule.on, emit);
            // 最後の1つ（足す1つ）の前は、少し間をあける
            state.timer = rule.on + rule.off + (!miss && state.input === taps.length - 1 ? 30 : 0);
            return;
        }
        state.plan = null;
        if (miss) {
            state.cpuLives--;
            emit?.({ type: 'cpumiss' });
            if (state.cpuLives <= 0) { end(state, true, emit); return; }
        } else {
            state.seq.push(taps[taps.length - 1]);
            emit?.({ type: 'cpuadd', panel: taps[taps.length - 1] });
            if (state.seq.length >= VS_MAX) { end(state, false, emit, true); return; }
        }
        state.step = 'ready';
        state.timer = PAUSE;
    }
}

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || command?.type !== 'tap') return false;
    const { panel } = command;
    if (!Number.isInteger(panel) || panel < 0 || panel >= state.panels || !['input', 'add'].includes(state.step)) return false;
    state.log.push([state.frame, 'tap', panel]);
    light(state, panel, FLASH, emit);
    state.bad = false;
    if (state.step === 'add') {
        state.seq.push(panel);
        emit?.({ type: 'added', panel });
        if (state.seq.length >= VS_MAX) end(state, false, emit, true);
        else {
            state.step = 'wait';
            state.timer = PAUSE;
        }
        return true;
    }
    const order = expectedOrder(state);
    if (panel !== order[state.input]) {
        state.bad = true;
        state.lives--;
        emit?.({ type: 'miss', panel, answer: order[state.input] });
        if (state.lives <= 0) end(state, false, emit);
        else {
            state.step = 'miss';
            state.timer = PAUSE * 2;
        }
        return true;
    }
    state.input++;
    if (state.input < order.length) return true;
    state.score = Math.max(state.score, order.length);
    emit?.({ type: 'good', length: order.length });
    if (state.vs) state.step = 'add';
    else if (order.length >= goalOf(state)) end(state, true, emit);
    else {
        state.step = 'good';
        state.timer = PAUSE;
    }
    return true;
}

export const outcomeOf = (state) => ({ score: state.score, won: state.won, draw: state.draw });

// 記録（[刻み, 'tap', パネル] の並び）を、押せる番まで進めながら順に入れ直す
// お手本の見せ直しがあると刻みの数は変わるので、順番だけで再現する
export function replay({ level, panels, reverse, vs, seed }, log) {
    const state = createGame({ level, panels, reverse, vs, seed });
    for (const [, , panel] of log) {
        while (state.phase === 'play' && !['input', 'add'].includes(state.step)) step(state);
        if (!applyCommand(state, { type: 'tap', panel })) break;
    }
    while (moving(state)) step(state);
    return state;
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || !PANEL_COUNTS.includes(saved.panels)) return null;
    if (!['ready', 'show', 'input', 'good', 'miss', 'add', 'wait', 'cpu'].includes(saved.step)) return null;
    const panelList = (list) => Array.isArray(list) && list.every(p => Number.isInteger(p) && p >= 0 && p < saved.panels);
    if (!panelList(saved.seq) || !saved.seq.length || !Array.isArray(saved.log)) return null;
    if (![saved.rng, saved.frame, saved.timer, saved.input, saved.lives, saved.cpuLives, saved.score, saved.turns, saved.flash].every(Number.isFinite)) return null;
    if (saved.step === 'cpu' && !panelList(saved.plan?.taps)) return null;
    return JSON.parse(JSON.stringify(saved));
}
