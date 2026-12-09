/**
 * ゴルフ・ソリティアのソルバー（DOM に触れない。乱数も時刻も使わない）
 *
 * 山札の並びも見たうえで、場の札を全部取って上がる手順を深さ優先で探す
 * - 調べた局面の数（maxNodes）で打ち切る。時間ではなく数で区切るので、どの端末でも同じ結果になる
 * - 局面は、列ごとの残り枚数（0〜5 を7列分）・山札をめくった枚数・捨て札の一番上の数。一度調べた局面は、鍵で覚えて調べ直さない
 * - 取る手を先に試す（残りの多い列から）。めくるのは最後
 * - 調べながら、残りが最も少ない局面も覚える。調べ尽くして上がれないと分かったときは、そこまで減らせる手順を返す
 *
 * solve(game, { maxNodes }) → { status: 'solved' | 'unsolvable' | 'unknown', commands, nodes, bestLeft, bestCommands }
 *   solved     上がれる。commands は game から上がりまでの操作の列（game.js の applyCommand にそのまま通せる）
 *   unsolvable 調べ尽くして、上がれないと分かった。bestLeft は、いちばん減らせたときの残り枚数、bestCommands はその手順
 *   unknown    打ち切りまでに決まらなかった。bestLeft・bestCommands は、そこまでに見つけた最良
 */

import { COLUMNS, RANKS, rankOf, topCard, createGame, mixSeed } from './game.js';

export const DEFAULT_MAX_NODES = 2000000;
// 「解ける配置だけ」で、1つの配置を調べる上限と、調べる配置の数の上限
export const SELECT_MAX_NODES = 100000;
export const SELECT_MAX_TRIES = 80;

const HEIGHTS = 6; // 1列は 0〜5 枚
const DRAW_SLOTS = 17;

// game.js の局面を、ソルバーの問題に直す
function fromGame(game) {
    return {
        wrap: game.wrap,
        ranks: game.columns.map(column => column.map(rankOf)), // 奥から手前
        draws: game.stock.slice().reverse().map(rankOf), // めくる順
        start: { heights: game.columns.map(column => column.length), drawn: 0, top: rankOf(topCard(game)) }
    };
}

const keyOf = (s) => {
    let key = 0;
    for (let i = 0; i < COLUMNS; i++) key = key * HEIGHTS + s.heights[i];
    return (key * DRAW_SLOTS + s.drawn) * RANKS + s.top;
};
const total = (heights) => heights.reduce((sum, n) => sum + n, 0);

// 次の手の一覧（よさそうな順）。1手は { state（次の局面）, command（手順に直すための記録） }
function expand(p, s) {
    const moves = [];
    for (let col = 0; col < COLUMNS; col++) {
        const h = s.heights[col];
        if (!h) continue;
        const rank = p.ranks[col][h - 1];
        const diff = Math.abs(rank - s.top);
        if (diff !== 1 && !(p.wrap && diff === RANKS - 1)) continue;
        const heights = s.heights.slice();
        heights[col] = h - 1;
        moves.push({ state: { heights, drawn: s.drawn, top: rank }, command: { type: 'take', col }, height: h });
    }
    moves.sort((l, r) => r.height - l.height);
    if (s.drawn < p.draws.length) moves.push({ state: { heights: s.heights, drawn: s.drawn + 1, top: p.draws[s.drawn] }, command: { type: 'draw' } });
    return moves;
}

function pathCommands(node) {
    const commands = [];
    for (let n = node; n.parent; n = n.parent) commands.push(n.command);
    return commands.reverse();
}

export function solve(game, { maxNodes = DEFAULT_MAX_NODES } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0, bestLeft: 0, bestCommands: [] };
    const p = fromGame(game);
    const root = { state: p.start, parent: null, command: null };
    const seen = new Set([keyOf(root.state)]);
    const stack = [root];
    let best = root;
    let bestLeft = total(root.state.heights);
    let nodes = 0;
    const result = (status, commands = []) => ({ status, commands, nodes, bestLeft, bestCommands: pathCommands(best) });
    while (stack.length) {
        if (nodes >= maxNodes) return result('unknown');
        const node = stack.pop();
        nodes++;
        const children = expand(p, node.state);
        // よさそうな手を先に調べるので、逆の順に積む
        for (let c = children.length - 1; c >= 0; c--) {
            const { state, command } = children[c];
            const key = keyOf(state);
            if (seen.has(key)) continue;
            seen.add(key);
            const child = { state, parent: node, command };
            const left = total(state.heights);
            if (left < bestLeft) {
                best = child;
                bestLeft = left;
            }
            if (left === 0) {
                const commands = pathCommands(child);
                return { status: 'solved', commands, nodes, bestLeft: 0, bestCommands: commands };
            }
            stack.push(child);
        }
    }
    return result('unsolvable');
}

/**
 * 解ける配置を探す（ジェネレーター）。base から決まる候補を順に調べ、1つ調べるたびに { index, seed, solved } を返す
 * 画面は、1つごとに描画へ戻りながら回す。上がれると分かった最初の候補で終わる
 * 決まらなかった配置（unknown）は選ばないので、選ばれるのは、上限までに手順が見つかる配置だけになる
 */
export function* solvableCandidates(base, { wrap = false, maxNodes = SELECT_MAX_NODES, maxTries = SELECT_MAX_TRIES } = {}) {
    for (let index = 0; index < maxTries; index++) {
        const seed = mixSeed(base, index);
        const solved = solve(createGame({ seed, wrap }), { maxNodes }).status === 'solved';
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
    const children = expand(p, p.start);
    return children.length ? children[0].command : null;
}
