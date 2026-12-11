/**
 * モンテカルロのソルバー（DOM に触れない。乱数も時刻も使わない）
 *
 * 山札の並びも見たうえで、上がりまでの手順を深さ優先で探す
 * - 調べた局面の数（maxNodes）で打ち切る。時間ではなく数で区切るので、どの端末でも同じ結果になる
 * - 局面は、場の札の数字の並び（詰めてあるので、先頭から連続して並ぶ）と、山札からあと何枚使ったか。使った枚数は、取った札の数から決まる
 *   数字が同じなら、スートは結果に関わらない
 * - 一度調べた局面は、鍵で覚えて調べ直さない
 *
 * solve(game, { maxNodes }) → { status: 'solved' | 'unsolvable' | 'unknown', commands, nodes }
 *   solved     上がれる。commands は game から上がりまでの操作の列（game.js の applyCommand にそのまま通せる）
 *   unsolvable 調べ尽くして、上がれないと分かった
 *   unknown    打ち切りまでに決まらなかった
 */

import { SLOTS, rankOf, isAdjacent, createGame, mixSeed } from './game.js';

export const DEFAULT_MAX_NODES = 200000;
// 「解ける配置だけ」で、1つの配置を調べる上限と、調べる配置の数の上限
export const SELECT_MAX_NODES = 20000;
export const SELECT_MAX_TRIES = 60;

// 隣り合う場の組（a < b）の一覧。場の札の数が少ないうちは、番号の小さい組だけを調べればよい
const NEIGHBORS = Array.from({ length: SLOTS }, (_, a) => Array.from({ length: SLOTS }, (__, b) => b).filter(b => b > a && isAdjacent(a, b)));

// game.js の局面を、ソルバーの問題に直す
function fromGame(game) {
    return {
        grid: game.grid.filter(card => card >= 0).map(rankOf),
        talon: game.stock.slice().reverse().map(rankOf) // 補充する順
    };
}

const keyOf = (grid, taken) => `${String.fromCharCode(...grid.map(rank => 65 + rank))}:${taken}`;

// 次の手の一覧（調べる順）。1手は { grid（次の場）, taken（次の山札の使用枚数）, command }
function expand(p, grid, taken) {
    const moves = [];
    for (let a = 0; a < grid.length; a++) {
        for (const b of NEIGHBORS[a]) {
            if (b >= grid.length || grid[a] !== grid[b]) continue;
            const next = [];
            for (let i = 0; i < grid.length; i++) if (i !== a && i !== b) next.push(grid[i]);
            let used = taken;
            while (next.length < SLOTS && used < p.talon.length) next.push(p.talon[used++]);
            moves.push({ grid: next, taken: used, command: { type: 'remove', a, b } });
        }
    }
    return moves;
}

export function solve(game, { maxNodes = DEFAULT_MAX_NODES } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const p = fromGame(game);
    const root = { grid: p.grid, taken: 0, parent: null, command: null };
    const seen = new Set([keyOf(root.grid, root.taken)]);
    const stack = [root];
    let nodes = 0;
    while (stack.length) {
        if (nodes >= maxNodes) return { status: 'unknown', commands: [], nodes };
        const node = stack.pop();
        nodes++;
        const children = expand(p, node.grid, node.taken);
        // 先に調べる手を最後に積む
        for (let c = children.length - 1; c >= 0; c--) {
            const move = children[c];
            const child = { grid: move.grid, taken: move.taken, parent: node, command: move.command };
            if (!child.grid.length) return { status: 'solved', commands: pathCommands(child), nodes };
            const key = keyOf(child.grid, child.taken);
            if (seen.has(key)) continue;
            seen.add(key);
            stack.push(child);
        }
    }
    return { status: 'unsolvable', commands: [], nodes };
}

function pathCommands(node) {
    const commands = [];
    for (let n = node; n.parent; n = n.parent) commands.push(n.command);
    return commands.reverse();
}

/**
 * 解ける配置を探す（ジェネレーター）。base から決まる候補を順に調べ、1つ調べるたびに { index, seed, solved } を返す
 * 画面は、1つごとに描画へ戻りながら回す。上がれると分かった最初の候補で終わる
 * 決まらなかった配置（unknown）は選ばないので、選ばれるのは、上限までに手順が見つかる配置だけになる
 */
export function* solvableCandidates(base, { maxNodes = SELECT_MAX_NODES, maxTries = SELECT_MAX_TRIES } = {}) {
    for (let index = 0; index < maxTries; index++) {
        const seed = mixSeed(base, index);
        const solved = solve(createGame({ seed }), { maxNodes }).status === 'solved';
        yield { index, seed, solved };
        if (solved) return;
    }
}

// 解ける配置のシード（見つからなければ、最初の候補。まず起きない）
export function pickSolvableSeed(base, options) {
    for (const candidate of solvableCandidates(base, options)) if (candidate.solved) return candidate.seed;
    return mixSeed(base, 0);
}

/**
 * ソルバーが最初に調べる手（手順が決まらないときのおすすめに使う）。なければ null
 * 返り値は game.js の操作
 */
export function firstChoice(game) {
    if (game.won) return null;
    const p = fromGame(game);
    const moves = expand(p, p.grid, 0);
    return moves.length ? moves[0].command : null;
}
