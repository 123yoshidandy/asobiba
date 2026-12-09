/**
 * トライピークスのソルバー（DOM に触れない。乱数も時刻も使わない）
 *
 * 山札の並びも見たうえで、場札を全部取って上がる手順を深さ優先で探す
 * - 調べた局面の数（maxNodes）で打ち切る。時間ではなく数で区切るので、どの端末でも同じ結果になる
 * - 局面は、取った場札の集合（28ビット）・山札をめくった枚数・台札の一番上の数。点や連続は上がれるかに関わらないので持たない
 * - 一度調べた局面は、鍵で覚えて調べ直さない
 * - 場札を取る手を先に試す。取る手は、取ったあとに新しく取れるようになる札が多いものを先にする。めくるのは最後
 *
 * solve(game, { maxNodes }) → { status: 'solved' | 'unsolvable' | 'unknown', commands, nodes }
 *   solved     上がれる。commands は game から上がりまでの操作の列（game.js の applyCommand にそのまま通せる）
 *   unsolvable 調べ尽くして、上がれないと分かった
 *   unknown    打ち切りまでに決まらなかった
 */

import { SLOTS, RANKS, coveredBy, rankOf, topCard, createGame, mixSeed } from './game.js';

export const DEFAULT_MAX_NODES = 200000;
// 「解ける配置だけ」で、1つの配置を調べる上限と、調べる配置の数の上限
export const SELECT_MAX_NODES = 20000;
export const SELECT_MAX_TRIES = 60;

const COVER = Array.from({ length: SLOTS }, (_, i) => coveredBy(i).reduce((mask, j) => mask | (1 << j), 0));
// 札 j が取られると、新しく取れるようになるかもしれない札（j を隠している札）
const COVERS = Array.from({ length: SLOTS }, (_, j) => Array.from({ length: SLOTS }, (__, i) => i).filter(i => coveredBy(i).includes(j)));
const ALL = (1 << SLOTS) - 1;

// game.js の局面を、ソルバーの問題に直す
function fromGame(game) {
    const draws = game.stock.slice().reverse(); // めくる順
    return {
        ranks: game.tableau.map(card => (card < 0 ? -1 : rankOf(card))),
        draws: draws.map(rankOf),
        start: {
            removed: game.tableau.reduce((mask, card, i) => (card < 0 ? mask | (1 << i) : mask), 0),
            drawn: 0,
            top: rankOf(topCard(game))
        }
    };
}

const keyOf = (s) => (s.removed * 24 + s.drawn) * RANKS + s.top;
const adjacent = (a, b) => {
    const diff = Math.abs(a - b);
    return diff === 1 || diff === RANKS - 1;
};
const isFree = (removed, i) => !(removed & (1 << i)) && (removed & COVER[i]) === COVER[i];

// 次の手の一覧（よさそうな順）。1手は { state（次の局面）, command（手順に直すための記録） }
function expand(p, s) {
    const takes = [];
    for (let i = 0; i < SLOTS; i++) {
        if (!isFree(s.removed, i) || !adjacent(p.ranks[i], s.top)) continue;
        const removed = s.removed | (1 << i);
        // 取ったあとに、新しく取れるようになる札の数
        let opened = 0;
        for (const parent of COVERS[i]) if (isFree(removed, parent) && !isFree(s.removed, parent)) opened++;
        takes.push({ state: { removed, drawn: s.drawn, top: p.ranks[i] }, command: { type: 'take', index: i }, opened });
    }
    takes.sort((l, r) => r.opened - l.opened);
    const moves = takes;
    if (s.drawn < p.draws.length) moves.push({ state: { removed: s.removed, drawn: s.drawn + 1, top: p.draws[s.drawn] }, command: { type: 'draw' } });
    return moves;
}

export function solve(game, { maxNodes = DEFAULT_MAX_NODES } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const p = fromGame(game);
    const root = { state: p.start, parent: null, command: null };
    const seen = new Set([keyOf(root.state)]);
    const stack = [root];
    let nodes = 0;
    while (stack.length) {
        if (nodes >= maxNodes) return { status: 'unknown', commands: [], nodes };
        const node = stack.pop();
        nodes++;
        const children = expand(p, node.state);
        // よさそうな手を先に調べるので、逆の順に積む
        for (let c = children.length - 1; c >= 0; c--) {
            const { state, command } = children[c];
            const child = { state, parent: node, command };
            if (state.removed === ALL) return { status: 'solved', commands: pathCommands(child), nodes };
            const key = keyOf(state);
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
    const children = expand(p, p.start);
    return children.length ? children[0].command : null;
}
