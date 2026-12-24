/**
 * つながりの塔の決まり（DOM に依存しない）
 *
 * 六角に並ぶ置き場（たて5列。39か所。大きい盤は49か所）に、赤い芯3個と白黒の駒を、点対称にでたらめに並べて始める（種で決まる）
 * 塔は、いちばん上の駒の色の人のもの。色 1（白）が先手
 *
 * - 手番：自分の塔を1つ選び、塔の高さと同じ数だけ一直線に動かして、別の塔の上に載せる。空いた置き場はまたげる
 * - 6方向をすべて塔に囲まれた塔と、赤い芯だけの塔は動かせない
 * - 動かしたあと、赤い芯のある塔とつながっていない塔は、盤から消える
 * - 動かせない人は番を飛ばす。2人とも動かせなくなったら、自分の塔の駒の数が多いほうの勝ち（同じなら引き分け）
 */

import { createRandom } from './random.js';

export const VARIANT = { key: 'variant', label: '盤の大きさ', default: 'small', options: [['small', '39か所'], ['large', '49か所']] };
export const normalizeVariant = (v) => (v === 'large' ? 'large' : 'small');
export const COLOR_NAME = { 1: '白', 2: '黒' };
export const CORE = 3;
export const MAX_TURNS = 0; // 動かすたびに塔が減るので必ず終わる
export const COMMAND_FIELDS = { move: ['from', 'to'] };
export const REASON_TEXT = { score: '2人とも動かせなくなりました', timeout: '時間切れです' };
export const REASON_LOG = REASON_TEXT;
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 1, noise: 12, slip: 0.3 },
    strong: { depth: 2, maxDepth: 5, nodeLimit: 7000, noise: 0.5 }
};

// ---- 盤の形 ----

// 置き場の位置 [列 x（0〜4）, 縦の位置 y2（点の間隔の半分が1）]
function build(longest) {
    const spots = [];
    for (let x = 0; x < 5; x++) {
        const off = Math.abs(x - 2);
        for (let i = 0; i < longest - off; i++) spots.push([x, off + i * 2]);
    }
    const index = new Map(spots.map(([x, y], i) => [`${x},${y}`, i]));
    const dirs = [[0, -2], [1, -1], [1, 1], [0, 2], [-1, 1], [-1, -1]];
    const next = spots.map(([x, y]) => dirs.map(([dx, dy]) => index.get(`${x + dx},${y + dy}`) ?? -1));
    const names = spots.map(([x], i) => `${'abcde'[x]}${spots.filter(([x2], j) => x2 === x && j <= i).length}`);
    return { spots, next, names, rows: longest };
}
const BOARDS = { small: build(9), large: build(11) };
export const boardOf = (state) => BOARDS[state.large ? 'large' : 'small'];
export const ptName = (state, pt) => boardOf(state).names[pt];

// ---- 局面 ----

export const createState = (variant = 'small', seed = 1) => {
    const large = normalizeVariant(variant) === 'large';
    const count = BOARDS[large ? 'large' : 'small'].spots.length;
    const random = createRandom(seed >>> 0);
    // 置き場は、まん中を挟んで点対称の組にする（i と count-1-i）
    const pairs = Array.from({ length: (count - 1) / 2 }, (_, i) => i);
    for (let i = pairs.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
    }
    const top = Array(count).fill(0);
    top[(count - 1) / 2] = CORE;
    pairs.forEach((pt, n) => {
        const white = random() < 0.5 ? 1 : 2;
        top[pt] = n === 0 ? CORE : white;
        top[count - 1 - pt] = n === 0 ? CORE : 3 - white;
    });
    return { large, h: Array(count).fill(1), top, core: top.map(v => (v === CORE ? 1 : 0)), turn: 1, mover: 1, phase: 'move', winner: 0, reason: null };
};

export const stepOf = () => 'move';

const surrounded = (state, pt) => boardOf(state).next[pt].every(n => n >= 0 && state.h[n] > 0);

export function movesFrom(state, from) {
    const list = [];
    if (!state.h[from] || surrounded(state, from)) return list;
    const { next } = boardOf(state);
    for (let d = 0; d < 6; d++) {
        let pt = from;
        for (let i = 0; i < state.h[from] && pt >= 0; i++) pt = next[pt][d];
        if (pt >= 0 && state.h[pt]) list.push(pt);
    }
    return list;
}

function movesOf(state, color) {
    const list = [];
    for (let from = 0; from < state.top.length; from++) {
        if (state.top[from] === color) for (const to of movesFrom(state, from)) list.push({ type: 'move', from, to });
    }
    return list;
}

export const legalCommands = (state) => (state.winner ? [] : movesOf(state, state.turn));

export function commandError(state, command) {
    if (legalCommands(state).some(c => c.from === command.from && c.to === command.to)) return null;
    return 'その塔は、そこへは動かせません';
}

export const scoreOf = (state, color) => state.h.reduce((n, v, pt) => n + (state.top[pt] === color ? v : 0), 0);

// 赤い芯のある塔とつながっていない塔
export function cutOff(state) {
    const { next } = boardOf(state);
    const linked = new Set();
    const queue = state.core.map((v, pt) => (v ? pt : -1)).filter(pt => pt >= 0);
    queue.forEach(pt => linked.add(pt));
    while (queue.length) {
        for (const pt of next[queue.pop()]) {
            if (pt >= 0 && state.h[pt] && !linked.has(pt)) {
                linked.add(pt);
                queue.push(pt);
            }
        }
    }
    return state.h.map((v, pt) => (v && !linked.has(pt) ? pt : -1)).filter(pt => pt >= 0);
}

const clear = (state, pt) => {
    state.h[pt] = 0;
    state.top[pt] = 0;
    state.core[pt] = 0;
};

export function applyTo(state, command) {
    const next = { ...state, h: state.h.slice(), top: state.top.slice(), core: state.core.slice() };
    const { from, to } = command;
    const { turn } = state;
    next.h[to] += next.h[from];
    next.core[to] += next.core[from];
    next.top[to] = next.top[from];
    clear(next, from);
    cutOff(next).forEach(pt => clear(next, pt));
    const can = [3 - turn, turn].find(color => movesOf(next, color).length);
    if (can) {
        next.turn = can;
        next.mover = can;
    } else {
        const a = scoreOf(next, 1);
        const b = scoreOf(next, 2);
        next.winner = a === b ? 3 : a > b ? 1 : 2;
        next.reason = 'score';
    }
    return next;
}

export const positionKey = () => null; // 塔が減るので、同じ局面は繰り返さない
export const viewOf = (state) => structuredClone(state);

export function describe(state, command) {
    return `${ptName(state, command.from)}の塔（高さ${state.h[command.from]}）を${ptName(state, command.to)}へ`;
}

export function evaluate(state, color) {
    const foe = 3 - color;
    let score = 0;
    for (let pt = 0; pt < state.h.length; pt++) {
        const owner = state.top[pt];
        if (owner !== color && owner !== foe) continue;
        const sign = owner === color ? 1 : -1;
        const moves = movesFrom(state, pt).length;
        // 駒の数に加え、動ける塔の数を見る
        score += sign * (4 * state.h[pt] + (moves ? 5 + moves : 0));
    }
    return score;
}
