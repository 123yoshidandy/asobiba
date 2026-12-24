/**
 * 道をたどる盤（左上から右下まで、地雷を踏まずに進む）。DOM に触れない
 *
 * いくつかのマスの数字が、最初から見えている。開けられるのは、左上から開いたマスがたてよこに続いた「道」の、たてよこのとなりだけ
 * 右下のマスが道につながったらクリア。盤は、論理だけで右下まで進めることを確かめて作る（乱数はシード付き、打ち切りは回数）
 */

import { createRandom, shuffle } from './random.js';
import { countNumbers, neighborsOf, mixSeed, LEVELS, PATH_MINES } from './game.js';
import { deduce } from './solver.js';

const ATTEMPTS = 40;
const FIRST_CLUES = 0.12; // はじめに見せる数字の割合（足りなければ、進めなくなった所に足す）
const MAX_NODES = 2000;

// たてよこのとなり
export function sidesOf(cols, rows, i) {
    const [x, y] = [i % cols, Math.floor(i / cols)];
    const list = [];
    if (y > 0) list.push(i - cols);
    if (x > 0) list.push(i - 1);
    if (x < cols - 1) list.push(i + 1);
    if (y < rows - 1) list.push(i + cols);
    return list;
}

// 左上から、pass のマスをたてよこにたどって着くマス
export function reachFrom(cols, rows, pass) {
    const seen = new Uint8Array(cols * rows);
    const stack = pass(0) ? [0] : [];
    if (stack.length) seen[0] = 1;
    while (stack.length) {
        for (const j of sidesOf(cols, rows, stack.pop())) {
            if (seen[j] || !pass(j)) continue;
            seen[j] = 1;
            stack.push(j);
        }
    }
    return seen;
}

// 次に開けられる、道のとなりの閉じたマス
export function frontierOf(cols, rows, open) {
    const reach = reachFrom(cols, rows, (i) => open(i));
    const out = new Set();
    reach.forEach((value, i) => {
        if (value) for (const j of sidesOf(cols, rows, i)) if (!open(j)) out.add(j);
    });
    return out;
}

// clues の数字が見えた状態から、論理だけで進む。add を渡すと、行き詰まるたびに数字を1つ足す
function walk({ cols, rows, mineCount, mines, numbers }, clues, add) {
    const nb = neighborsOf(cols, rows);
    const goal = cols * rows - 1;
    const state = new Array(cols * rows).fill(-1);
    const open = (i) => state[i] >= 0;
    for (const i of clues) state[i] = numbers[i];
    const flood = (from) => {
        const stack = [from];
        while (stack.length) {
            const i = stack.pop();
            if (state[i] >= 0 || mines[i]) continue;
            state[i] = numbers[i];
            if (numbers[i] === 0) stack.push(...nb[i]);
        }
    };
    for (;;) {
        if (reachFrom(cols, rows, open)[goal]) return true;
        const frontier = frontierOf(cols, rows, open);
        const { safe } = deduce({ cols, rows, mineCount, state }, { maxNodes: MAX_NODES });
        const next = [...safe.keys()].filter(i => frontier.has(i));
        if (next.length) {
            next.forEach(flood);
            continue;
        }
        const clue = add?.(state, frontier);
        if (clue === undefined) return false;
        clues.add(clue);
        state[clue] = numbers[clue]; // 見せるだけの数字は、0 でも広げない
    }
}

function attempt(level, seed) {
    const { cols, rows } = LEVELS[level];
    const cells = cols * rows;
    const goal = cells - 1;
    const random = createRandom(seed);
    const mineCount = PATH_MINES[level];
    // 左上と右下の、まわりには地雷を置かない
    const nb = neighborsOf(cols, rows);
    const keep = new Set([0, goal, ...nb[0], ...nb[goal]]);
    const pool = [];
    for (let i = 0; i < cells; i++) if (!keep.has(i)) pool.push(i);
    shuffle(pool, random);
    const mines = new Array(cells).fill(0);
    for (let k = 0; k < mineCount; k++) mines[pool[k]] = 1;
    if (!reachFrom(cols, rows, (i) => !mines[i])[goal]) return null;
    const board = { cols, rows, mineCount, mines, numbers: countNumbers(cols, rows, mines) };

    const others = pool.slice(mineCount);
    shuffle(others, random);
    const clues = new Set([0, goal, ...others.slice(0, Math.round(others.length * FIRST_CLUES))]);
    // 足す数字は、道の先（道のとなりの近く）の安全なマスから選ぶ
    const add = (state, frontier) => {
        const near = [...new Set([...frontier].flatMap(i => [i, ...nb[i]]))].filter(i => !mines[i] && state[i] < 0);
        const list = near.length ? near : others.filter(i => state[i] < 0);
        return list.length ? list[Math.floor(random() * list.length)] : undefined;
    };
    if (!walk(board, clues, add)) return null;
    // 見える数字だけで右下につながっていたら作り直し。全部を最初に見せた形でも、進めることを確かめる
    if (reachFrom(cols, rows, (i) => clues.has(i))[goal]) return null;
    if (!walk(board, new Set(clues))) return null;
    return { mines, clues: [...clues].sort((a, b) => a - b) };
}

const CACHE = new Map(); // 「元に戻す」や記録の再現で、同じ盤を何度も作らない

// シードから、盤（地雷の置き方と、最初から見える数字のマス）を作る
export function buildPath(level, seed) {
    const key = `${level}:${seed >>> 0}`;
    let found = CACHE.get(key);
    if (found) return found;
    for (let k = 0; k < ATTEMPTS && !found; k++) found = attempt(level, k === 0 ? seed >>> 0 : mixSeed(seed, k));
    if (!found) throw new Error('道をたどる盤を作れませんでした');
    if (CACHE.size >= 8) CACHE.delete(CACHE.keys().next().value);
    CACHE.set(key, found);
    return found;
}
