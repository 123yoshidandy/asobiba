/**
 * 四川省のソルバー。DOM に触れない
 *
 * 今の局面から、並べ替えを使わずに消し切れる手順を、深さ優先で探す（同じ局面は1度だけ調べる）
 * 打ち切りは、時間ではなく調べた局面の数で決める（どの端末でも同じ答えになる）
 * 並べ替えは、ここでは使わない（使わずに消し切れるかだけを見る）
 */

import { legalPairs, cloneGame } from './game.js';

export const DEFAULT_MAX_NODES = 20000;

// 消す順の目安：同じ絵柄の残りが2枚のペアは、ほかの牌に響かないので先。あとは、消したあとにつなげるペアが多く残る順
function order(game, pairs) {
    const left = new Map();
    for (const kind of game.tiles) if (kind >= 0) left.set(kind, (left.get(kind) ?? 0) + 1);
    const scored = pairs.map(pair => {
        const kind = game.tiles[pair.a];
        if (left.get(kind) === 2) return { pair, score: -1 };
        game.tiles[pair.a] = -1;
        game.tiles[pair.b] = -1;
        const open = legalPairs(game).length;
        game.tiles[pair.a] = kind;
        game.tiles[pair.b] = kind;
        return { pair, score: -open };
    });
    return scored.sort((x, y) => x.score - y.score).map(item => item.pair);
}

/**
 * 返り値：{ status, commands, nodes }
 *   status：'solved'（手順が見つかった。commands がその手順）・'dead'（今、消せるペアがない）・
 *           'unsolvable'（すべて調べて、消し切れる手順がない）・'unknown'（上限までに決まらなかった）
 */
export function solve(game, { maxNodes = DEFAULT_MAX_NODES, deadline = Infinity } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const work = cloneGame(game);
    const rootPairs = legalPairs(work);
    if (!rootPairs.length) return { status: 'dead', commands: [], nodes: 0 };
    const seen = new Set();
    const path = [];
    let nodes = 0;
    let gaveUp = false;

    const dfs = (pairs, remaining) => {
        if (remaining === 0) return true;
        if (++nodes > maxNodes || (nodes % 256 === 0 && Date.now() > deadline)) {
            gaveUp = true;
            return false;
        }
        const key = work.tiles.join(',');
        if (seen.has(key)) return false;
        seen.add(key);
        for (const pair of order(work, pairs)) {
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

    if (dfs(rootPairs, work.remaining)) return { status: 'solved', commands: path, nodes };
    return { status: gaveUp ? 'unknown' : 'unsolvable', commands: [], nodes };
}
