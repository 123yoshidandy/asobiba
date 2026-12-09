/**
 * 麻雀ソリティアのソルバー。DOM に触れない
 *
 * 今の局面から、並べ替えを使わずに消し切れる手順を、深さ優先で探す（同じ局面は1度だけ調べる）
 * 打ち切りは、時間ではなく調べた局面の数で決める（どの端末でも同じ答えになる）
 * 並べ替えは、ここでは使わない（使わずに消し切れるかだけを見る）
 *
 * 行き詰まったら、並べ順をゆらしてやり直す（1回の探索は ATTEMPT_NODES 局面まで。ゆらぎはシードから決まる）。深く入り込んだ失敗から抜けやすい
 * 絞り込み：取り方によって結果が変わらない手は、枝分かれさせない
 *   - 残りが2枚の絵柄で、2枚とも取れるなら、その組はいつ取っても同じ（ほかの組み方がない）ので、それだけを選ぶ
 *   - 4枚とも取れる絵柄は、どの組から取っても同じなので、1組だけを選ぶ
 */

import { createRandom } from './random.js';
import { geometry, freeTiles, legalPairs, cloneGame, mixSeed } from './game.js';

export const DEFAULT_MAX_NODES = 20000;
const ATTEMPT_NODES = 1500; // 1回の探索で調べる局面の数（行き詰まったら、並べ順をゆらしてやり直す）
const NOISE = 150; // やり直すときの並べ順のゆらぎ（open の1枚分が100）

// 取っても枝分かれにならない組があれば、それだけを返す
function forcedPair(geom, tiles, pairs) {
    const left = new Map();
    for (const kind of tiles) if (kind >= 0) left.set(kind, (left.get(kind) ?? 0) + 1);
    const freeCount = new Map();
    for (const { a } of pairs) freeCount.set(tiles[a], 0);
    for (const i of freeTiles(geom, tiles)) if (freeCount.has(tiles[i])) freeCount.set(tiles[i], freeCount.get(tiles[i]) + 1);
    for (const pair of pairs) {
        const kind = tiles[pair.a];
        if (left.get(kind) === 2 || (left.get(kind) === 4 && freeCount.get(kind) === 4)) return pair;
    }
    return null;
}

// 牌 b が、牌 a の上に（間の牌を伝って）重なっているか
function coveredBy(geom, tiles, a, b) {
    const stack = [a];
    const seen = new Set([a]);
    while (stack.length) {
        const i = stack.pop();
        for (const j of geom.above[i]) {
            if (tiles[j] < 0 || seen.has(j)) continue;
            if (j === b) return true;
            seen.add(j);
            stack.push(j);
        }
    }
    return false;
}

// 残りが2枚の絵柄で、片方がもう片方の上にあるなら、その2枚は取れない（消し切れない局面）
function deadKind(geom, tiles) {
    const byKind = new Map();
    for (let i = 0; i < geom.n; i++) {
        if (tiles[i] < 0) continue;
        if (!byKind.has(tiles[i])) byKind.set(tiles[i], []);
        byKind.get(tiles[i]).push(i);
    }
    for (const cells of byKind.values()) {
        if (cells.length !== 2) continue;
        const [a, b] = cells;
        if (coveredBy(geom, tiles, a, b) || coveredBy(geom, tiles, b, a)) return true;
    }
    return false;
}

// 消す順の目安：消したあとに取れる牌が多く残る組から
function order(geom, tiles, pairs, random) {
    const scored = pairs.map(pair => {
        const kind = tiles[pair.a];
        tiles[pair.a] = -1;
        tiles[pair.b] = -1;
        const open = freeTiles(geom, tiles).length;
        tiles[pair.a] = kind;
        tiles[pair.b] = kind;
        const pos = geom.pos;
        return { pair, score: -(open * 100 + (pos[pair.a].z + pos[pair.b].z) * 10 + Math.abs(pos[pair.a].x - 14) / 10 + Math.abs(pos[pair.b].x - 14) / 10 + (random ? random() * NOISE : 0)) };
    });
    return scored.sort((x, y) => x.score - y.score).map(item => item.pair);
}

/**
 * 返り値：{ status, commands, nodes }
 *   status：'solved'（手順が見つかった。commands がその手順）・'dead'（今、取れるペアがない）・
 *           'unsolvable'（すべて調べて、消し切れる手順がない）・'unknown'（上限までに決まらなかった）
 */
export function solve(game, { maxNodes = DEFAULT_MAX_NODES, deadline = Infinity } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const geom = geometry(game.layout);
    const rootPairs = legalPairs(game);
    if (!rootPairs.length) return { status: 'dead', commands: [], nodes: 0 };
    let total = 0;

    // 1回の探索。返り値：'solved'・'unsolvable'（すべて調べた）・'gaveup'（局面の数か時間の上限）
    const attempt = (random, budget, commands) => {
        const work = cloneGame(game);
        const seen = new Set();
        const path = [];
        let nodes = 0;
        let gaveUp = false;
        const dfs = (pairs, remaining) => {
            if (remaining === 0) return true;
            if (++nodes > budget || (nodes % 256 === 0 && Date.now() > deadline)) {
                gaveUp = true;
                return false;
            }
            const key = work.tiles.join(',');
            if (seen.has(key)) return false;
            seen.add(key);
            if (deadKind(geom, work.tiles)) return false;
            const forced = forcedPair(geom, work.tiles, pairs);
            for (const pair of forced ? [forced] : order(geom, work.tiles, pairs, random)) {
                const kind = work.tiles[pair.a];
                work.tiles[pair.a] = -1;
                work.tiles[pair.b] = -1;
                path.push({ type: 'remove', a: pair.a, b: pair.b });
                const next = remaining === 2 ? [] : legalPairs(work);
                if ((remaining === 2 || next.length) && dfs(next, remaining - 2)) return true;
                path.pop();
                work.tiles[pair.a] = kind;
                work.tiles[pair.b] = kind;
                if (gaveUp) return false;
            }
            return false;
        };
        const solved = dfs(rootPairs, work.remaining);
        total += Math.min(nodes, budget);
        if (solved) commands.push(...path);
        return solved ? 'solved' : gaveUp ? 'gaveup' : 'unsolvable';
    };

    // 決まった並べ順で1回、だめなら、シードから決まるゆらぎでやり直す（どの端末でも同じ答えになる）
    for (let i = 0; total < maxNodes && Date.now() <= deadline; i++) {
        const commands = [];
        const status = attempt(i === 0 ? null : createRandom(mixSeed(game.seed, 5000 + i)), Math.min(ATTEMPT_NODES, maxNodes - total), commands);
        if (status === 'solved') return { status: 'solved', commands, nodes: total };
        if (status === 'unsolvable') return { status: 'unsolvable', commands: [], nodes: total };
    }
    return { status: 'unknown', commands: [], nodes: total };
}
