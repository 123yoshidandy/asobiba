/**
 * アコーディオンのソルバー（DOM に触れない。乱数も時刻も使わない）
 *
 * 上がりまでの手順を、深さ優先で探す
 * - 次の手を決めるのは各山の一番上の札だけなので、局面は「山の一番上の札の列」で表せる。同じ列になった局面は、
 *   一度調べて上がれなかったら、調べ直さない（調べた失敗を覚える）
 * - 調べた局面の数（maxNodes）で打ち切る。時間ではなく数で区切るので、どの端末でも同じ結果になる
 *
 * solve(game, { maxNodes }) → { status: 'solved' | 'unsolvable' | 'unknown', commands, nodes }
 *   solved     上がれる。commands は game から上がりまでの操作の列（game.js の applyCommand にそのまま通せる）
 *   unsolvable 調べ尽くして、上がれないと分かった
 *   unknown    打ち切りまでに決まらなかった
 */

import { REACH, DEAL_MAX, matches, topOf, createGame, mixSeed } from './game.js';

export const DEFAULT_MAX_NODES = 300000;
// 「解ける配置だけ」で、1つの配置を調べる上限と、調べる配置の数の上限
export const SELECT_MAX_NODES = 20000;
export const SELECT_MAX_TRIES = 60;

const keyOf = (tops) => String.fromCharCode(...tops.map(card => 48 + card));

// tops の局面から動かせる手（from と to）を、探す順に並べる：左の山から、すぐ左を先に
// （測定では、右から探すより、左から探すほうが、同じ局面数でずっと多くの配置で手順が見つかる）
function movesOf(tops) {
    const moves = [];
    for (let from = 1; from < tops.length; from++) {
        for (const d of REACH) {
            if (from - d >= 0 && matches(tops[from], tops[from - d])) moves.push({ from, to: from - d });
        }
    }
    return moves;
}

export function solve(game, { maxNodes = DEFAULT_MAX_NODES } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const dead = new Set();
    let nodes = 0;
    let aborted = false;
    const path = [];

    const search = (tops) => {
        if (tops.length === 1) return true;
        const key = keyOf(tops);
        if (dead.has(key)) return false;
        if (++nodes > maxNodes) {
            aborted = true;
            return false;
        }
        for (const { from, to } of movesOf(tops)) {
            const next = tops.slice();
            next[to] = tops[from];
            next.splice(from, 1);
            path.push({ type: 'move', from, to });
            if (search(next)) return true;
            path.pop();
            if (aborted) return false;
        }
        dead.add(key);
        return false;
    };

    const solved = search(game.piles.map(topOf));
    if (solved) return { status: 'solved', commands: path, nodes };
    return { status: aborted ? 'unknown' : 'unsolvable', commands: [], nodes };
}

// 最初に調べる手（手順が決まらないときに、「よさそうな手」としてすすめる）
export function firstChoice(game) {
    const [first] = movesOf(game.piles.map(topOf));
    return first ? { type: 'move', from: first.from, to: first.to } : null;
}

/**
 * 解ける配置を選ぶ（候補のディール番号を順に返す（base が最初。以降は base から決まる番号）。画面は、1つ調べるたびに描画へ戻れる）
 * { seed, solved } を返す。solved が true の最初の配置を使い、なければ最初の候補を使う
 */
export function* solvableCandidates(base, { maxNodes = SELECT_MAX_NODES, tries = SELECT_MAX_TRIES } = {}) {
    for (let i = 0; i < tries; i++) {
        const seed = i === 0 ? base : 1 + (mixSeed(base, i) % DEAL_MAX);
        const solved = solve(createGame({ seed }), { maxNodes }).status === 'solved';
        yield { seed, solved };
        if (solved) return;
    }
}
