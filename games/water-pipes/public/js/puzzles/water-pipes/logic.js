/**
 * 水道管つなぎのロジック。DOM に触れない
 *   問題  { width, height, source, tiles: [向き] }  マスの番号は r * width + c。向きは、管の口の和（上1・右2・下4・左8）
 *   状態  { cells: [0〜3] }                        マスごとの、右へ 90 度ずつ回した回数
 *   入力  { type: 'rotate', cell } / { type: 'set', cell, rotation }
 * 完成は、口がすべてとなりの口と合い（漏れがない）、水源からすべてのマスに水が届くこと
 */

import { createRandom, hashSeed, randomInt } from '../../random.js';

export const SIZES = { easy: 4, normal: 5, hard: 7 };
const DIRS = [1, 2, 4, 8];
export const opposite = (bit) => (bit <= 2 ? bit << 2 : bit >> 2);
export const rotate = (mask, times) => ((mask << times) | (mask >> (4 - times))) & 15;

// マスから向き bit のとなり（盤の外は -1）
export function neighbor(width, height, cell, bit) {
    const r = Math.floor(cell / width);
    const c = cell % width;
    if (bit === 1) return r > 0 ? cell - width : -1;
    if (bit === 2) return c + 1 < width ? cell + 1 : -1;
    if (bit === 4) return r + 1 < height ? cell + width : -1;
    return c > 0 ? cell - 1 : -1;
}

export const masksOf = (puzzle, rotations) => puzzle.tiles.map((mask, i) => rotate(mask, rotations[i]));

// 水の届くマス（水源から、口の合うとなりへ）と、水のあるマスの漏れ [マス, 向き]
export function flow(puzzle, masks) {
    const { width, height, source } = puzzle;
    const wet = new Array(masks.length).fill(false);
    wet[source] = true;
    const queue = [source];
    const leaks = [];
    for (let head = 0; head < queue.length; head++) {
        const cell = queue[head];
        for (const bit of DIRS) {
            if (!(masks[cell] & bit)) continue;
            const next = neighbor(width, height, cell, bit);
            if (next < 0 || !(masks[next] & opposite(bit))) leaks.push([cell, bit]);
            else if (!wet[next]) {
                wet[next] = true;
                queue.push(next);
            }
        }
    }
    return { wet, leaks };
}

// ---------- 解き手 ----------
// マスごとの候補（向き）の一覧を、となりと合わないものから消していく。fixed に、決まったマスを順に積む
function propagate(grid, domains, queue, fixed) {
    const { width, height } = grid;
    while (queue.length) {
        const cell = queue.pop();
        for (const bit of DIRS) {
            const next = neighbor(width, height, cell, bit);
            if (next < 0) continue;
            const can = domains[cell].some(mask => mask & bit);
            const must = domains[cell].every(mask => mask & bit);
            const back = opposite(bit);
            const kept = domains[next].filter(mask => (mask & back ? can : !must));
            if (kept.length === domains[next].length) continue;
            if (!kept.length) return false;
            domains[next] = kept;
            queue.push(next);
            if (kept.length === 1) fixed?.push(next);
        }
    }
    return true;
}

// 決まった口だけでつないだとき、輪ができるか、全体より小さいまま閉じるなら false（完成形は、全部を通る木）
function connectable(grid, domains) {
    const { width, height } = grid;
    const size = width * height;
    const parent = Array.from({ length: size }, (_, i) => i);
    const find = (i) => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
    };
    const open = [];
    for (let cell = 0; cell < size; cell++) {
        for (const bit of DIRS) {
            const next = neighbor(width, height, cell, bit);
            if (next < 0) continue;
            const has = domains[cell].filter(mask => mask & bit).length;
            if (has === domains[cell].length) {
                if (bit !== 2 && bit !== 4) continue; // 辺は1回だけ数える
                const a = find(cell);
                const b = find(next);
                if (a === b) return false;
                parent[a] = b;
            } else if (has) open.push(cell);
        }
    }
    const alive = new Set(open.map(find));
    const first = find(0);
    for (let cell = 0; cell < size; cell++) {
        const root = find(cell);
        if (!alive.has(root) && (root !== first || parent.some((_, i) => find(i) !== root))) return false;
    }
    return true;
}

function startDomains(puzzle) {
    const { width, height, tiles } = puzzle;
    return tiles.map((tile, cell) => [...new Set([0, 1, 2, 3].map(n => rotate(tile, n)))]
        .filter(mask => DIRS.every(bit => !(mask & bit) || neighbor(width, height, cell, bit) >= 0)));
}

// 解を limit まで数える。調べる節の数が nodeLimit を超えたら complete: false
export function solveTiles(puzzle, { limit = 2, nodeLimit = 4000 } = {}) {
    const solutions = [];
    let nodes = 0;
    const search = (domains) => {
        if (solutions.length >= limit || ++nodes > nodeLimit) return;
        if (!connectable(puzzle, domains)) return;
        let pick = -1;
        for (let i = 0; i < domains.length; i++) {
            if (domains[i].length > 1 && (pick < 0 || domains[i].length < domains[pick].length)) pick = i;
        }
        if (pick < 0) {
            const masks = domains.map(d => d[0]);
            if (flow(puzzle, masks).wet.every(Boolean)) solutions.push(masks);
            return;
        }
        for (const mask of domains[pick]) {
            const copy = domains.slice();
            copy[pick] = [mask];
            if (propagate(puzzle, copy, [pick])) search(copy);
        }
    };
    const domains = startDomains(puzzle);
    if (domains.every(d => d.length) && propagate(puzzle, domains, domains.map((_, i) => i))) search(domains);
    return { solutions, complete: nodes <= nodeLimit };
}

// となりから順に決まるマスの並び（ヒントの順番）
export function deductionOrder(puzzle) {
    const domains = startDomains(puzzle);
    const fixed = domains.flatMap((d, i) => (d.length === 1 ? [i] : []));
    propagate(puzzle, domains, domains.map((_, i) => i), fixed);
    return fixed;
}

// ---------- 問題を作る ----------
// すべてのマスを通る木を、でたらめに伸ばして作る（口が4つのマスは、回しても同じなので作らない）
function randomTree(random, width, height) {
    const masks = new Array(width * height).fill(0);
    const active = [randomInt(random, width * height)];
    const seen = new Set(active);
    while (active.length) {
        const at = random() < 0.5 ? active.length - 1 : randomInt(random, active.length);
        const cell = active[at];
        const options = DIRS.filter(bit => {
            const next = neighbor(width, height, cell, bit);
            return next >= 0 && !seen.has(next);
        });
        if (!options.length || (options.length && masks[cell].toString(2).split('1').length - 1 >= 3)) {
            active.splice(at, 1);
            continue;
        }
        const bit = options[randomInt(random, options.length)];
        const next = neighbor(width, height, cell, bit);
        masks[cell] |= bit;
        masks[next] |= opposite(bit);
        seen.add(next);
        active.push(next);
    }
    return seen.size === masks.length ? masks : null;
}

// 解が2つあるときの直し：違うマスに口を1つ足して輪を作り、輪のほかの所を切る（木のまま）
function reshape(random, width, height, masks, cell) {
    const bits = DIRS.filter(bit => !(masks[cell] & bit) && neighbor(width, height, cell, bit) >= 0);
    if (!bits.length) return false;
    const bit = bits[randomInt(random, bits.length)];
    const goal = neighbor(width, height, cell, bit);
    const from = new Map([[cell, null]]);
    const queue = [cell];
    for (let head = 0; head < queue.length && !from.has(goal); head++) {
        for (const d of DIRS) {
            if (!(masks[queue[head]] & d)) continue;
            const next = neighbor(width, height, queue[head], d);
            if (!from.has(next)) {
                from.set(next, [queue[head], d]);
                queue.push(next);
            }
        }
    }
    const loop = [];
    for (let at = goal; from.get(at); at = from.get(at)[0]) loop.push(from.get(at));
    const [a, d] = loop[randomInt(random, loop.length)];
    masks[cell] |= bit;
    masks[goal] |= opposite(bit);
    masks[a] &= ~d;
    masks[neighbor(width, height, a, d)] &= ~opposite(d);
    return true;
}

const count = (mask) => DIRS.filter(bit => mask & bit).length;

export function generate(seed, difficulty) {
    const size = SIZES[difficulty] ?? SIZES.normal;
    const random = createRandom(hashSeed(`water-pipes:${difficulty}:${seed}`));
    // 打ち切りは、作り直しと直しの回数
    for (let attempt = 0; attempt < 100; attempt++) {
        const masks = randomTree(random, size, size);
        if (!masks) continue;
        for (let fix = 0; fix < 60; fix++) {
            const puzzle = { width: size, height: size, source: Math.floor(size / 2) * size + Math.floor(size / 2), tiles: masks };
            const { solutions, complete } = solveTiles(puzzle);
            if (complete && solutions.length === 1 && masks.every(mask => count(mask) < 4)) {
                // 回して出題する。はじめから合っているマスは、少なめにする
                const tiles = masks.map(mask => rotate(mask, random() < 0.85 ? 1 + randomInt(random, 3) : 0));
                if (flow(puzzle, tiles).wet.every(Boolean)) tiles[puzzle.source] = rotate(tiles[puzzle.source], 1);
                return { ...puzzle, tiles };
            }
            const other = solutions.find(found => found.some((mask, i) => mask !== masks[i]));
            const differ = other ? other.flatMap((mask, i) => (mask !== masks[i] ? [i] : [])) : masks.map((_, i) => i);
            if (!reshape(random, size, size, masks, differ[randomInt(random, differ.length)])) break;
        }
    }
    throw new Error('問題を作れませんでした');
}
