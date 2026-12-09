/**
 * カルキュレーションのソルバー（DOM に触れない。乱数も時刻も使わない）
 *
 * 山札の並びも見たうえで、上がりまでの手順を深さ優先で探す
 * - 勝ち負けに関わるのはランクだけ（スートは関係しない）ので、札はランクだけで扱う
 * - 組札に置ける札（今の札・控えの一番上）は、置いて損をしないので、見つけしだいすべて置く。分かれ道は、
 *   組札に置けない今の札を、4つの控えのどれに置くかだけ。同じ中身の控え（空の控えどうしなど）は1つにまとめる
 * - 調べた局面の数（maxNodes）で打ち切る。時間ではなく数で区切るので、どの端末でも同じ結果になる
 * - 一度調べた局面は、文字列の鍵で覚えて調べ直さない（控えの並び順は区別しない）
 * - 控えへの置き方は、「置いた札が、下の札より先に要る」置き方を先に調べる（下の札を埋めないため）
 *
 * solve(game, { maxNodes }) → { status: 'solved' | 'unsolvable' | 'unknown', commands, nodes }
 *   solved     上がれる。commands は game から上がりまでの操作の列（game.js の applyCommand にそのまま通せる）
 *   unsolvable 調べ尽くして、上がれないと分かった
 *   unknown    打ち切りまでに決まらなかった
 */

import { RANKS, FOUNDATIONS, WASTES, rankOf, needRank, sequenceRank, createGame, mixSeed } from './game.js';

export const DEFAULT_MAX_NODES = 300000;
// 「解ける配置だけ」で、1つの配置を調べる上限と、調べる配置の数の上限
export const SELECT_MAX_NODES = 30000;
export const SELECT_MAX_TRIES = 40;

// game.js の局面を、ソルバーの局面に直す
function fromGame(game) {
    return {
        found: game.foundations.map(pile => pile.length),
        piles: game.waste.map(pile => pile.map(rankOf)),
        stock: game.stock.map(rankOf),
        n: game.stock.length // 山札の残り（stock の先頭から n 枚。一番上は stock[n - 1]）
    };
}

const copy = (s) => ({ found: s.found.slice(), piles: s.piles.map(pile => pile.slice()), stock: s.stock, n: s.n });

function keyOf(s) {
    const piles = s.piles.map(pile => String.fromCharCode(...pile.map(rank => 65 + rank))).sort();
    return `${s.n}|${s.found.join(',')}|${piles.join('|')}`;
}

const isWon = (s) => s.found.every(count => count === RANKS);

// 組札に置ける札（ランク）を置く先の組札の番号。なければ -1
function foundationFor(s, rank) {
    for (let i = 0; i < FOUNDATIONS; i++) if (needRank(i, s.found[i]) === rank) return i;
    return -1;
}

// 組札に置ける札を、置けなくなるまで置く（s を書き換え、操作を commands に足す）
function flush(s, commands) {
    for (let moved = true; moved;) {
        moved = false;
        const top = s.stock[s.n - 1];
        const i = s.n > 0 ? foundationFor(s, top) : -1;
        if (i >= 0) {
            commands.push({ type: 'move', from: 's', to: `f${i}` });
            s.n--;
            s.found[i]++;
            moved = true;
            continue;
        }
        for (let j = 0; j < WASTES; j++) {
            const pile = s.piles[j];
            if (!pile.length) continue;
            const k = foundationFor(s, pile[pile.length - 1]);
            if (k < 0) continue;
            commands.push({ type: 'move', from: `w${j}`, to: `f${k}` });
            pile.pop();
            s.found[k]++;
            moved = true;
        }
    }
}

// rank の札が、組札に要るまでの手数（今の組札の進み具合から数える）。どの組札にも要らなければ大きな値
function waitOf(s, rank) {
    let best = 99;
    for (let i = 0; i < FOUNDATIONS; i++) {
        for (let n = s.found[i]; n < RANKS; n++) {
            if (sequenceRank(i, n) === rank) {
                best = Math.min(best, n - s.found[i]);
                break;
            }
        }
    }
    return best;
}

/**
 * 今の札（組札に置けないもの）を置く控えの番号を、よさそうな順に並べる
 * 置いた札が、下の札と同じかそれより先に要るなら、下の札を邪魔しない。その中で差の小さいものが先。空の控えはその次
 */
function pileOrder(s) {
    const rank = s.stock[s.n - 1];
    const mine = waitOf(s, rank);
    const seen = new Set();
    const list = [];
    for (let j = 0; j < WASTES; j++) {
        const pile = s.piles[j];
        const id = pile.join(',');
        if (seen.has(id)) continue; // 中身が同じ控えは、どれに置いても同じ
        seen.add(id);
        let score;
        if (!pile.length) score = 1000;
        else {
            const below = waitOf(s, pile[pile.length - 1]);
            score = mine <= below ? below - mine : 2000 + (mine - below);
        }
        list.push({ j, score });
    }
    return list.sort((a, b) => a.score - b.score || a.j - b.j).map(item => item.j);
}

// 1番手の置き方から外れてよい回数の段階（最後は無制限＝すべての置き方）
const DISCREPANCY_STEPS = [0, 1, 2, 3, 5, 8, Infinity];

export function solve(game, { maxNodes = DEFAULT_MAX_NODES } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const commands = [];
    let nodes = 0;
    let aborted = false;

    // budget：あと何回、1番手でない置き方を選んでよいか。同じ局面は、より多い budget で調べ済みなら飛ばす
    const search = (root, limit) => {
        const seen = new Map();
        let pruned = false; // limit のせいで枝を切ったか（切っていなければ、調べ尽くしたことになる）
        const visit = (s, budget) => {
            const mark = commands.length;
            flush(s, commands);
            if (isWon(s)) return true;
            if (s.n === 0) {
                commands.length = mark;
                return false;
            }
            const key = keyOf(s);
            if ((seen.get(key) ?? -1) >= budget) {
                commands.length = mark;
                return false;
            }
            seen.set(key, budget);
            if (++nodes > maxNodes) {
                aborted = true;
                return false;
            }
            const after = commands.length;
            const order = pileOrder(s);
            for (let c = 0; c < order.length; c++) {
                if (c > budget) {
                    pruned = true;
                    break;
                }
                const j = order[c];
                const child = copy(s);
                child.piles[j].push(child.stock[--child.n]);
                commands.push({ type: 'move', from: 's', to: `w${j}` });
                if (visit(child, budget - c)) return true;
                if (aborted) return false;
                commands.length = after;
            }
            commands.length = mark;
            return false;
        };
        const found = visit(fromGame(game), limit);
        return { found, pruned };
    };

    for (const limit of DISCREPANCY_STEPS) {
        commands.length = 0;
        const { found, pruned } = search(game, limit);
        if (found) return { status: 'solved', commands: commands.slice(), nodes };
        if (aborted) return { status: 'unknown', commands: [], nodes };
        if (!pruned) return { status: 'unsolvable', commands: [], nodes };
    }
    return { status: 'unknown', commands: [], nodes };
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
 * 組札に置ける手があればそれ、なければ、今の札を置く控えのうち、一番よさそうなもの
 */
export function firstChoice(game) {
    if (game.won) return null;
    const s = fromGame(game);
    const commands = [];
    flush(s, commands);
    if (commands.length) return commands[0];
    if (!s.n) return null;
    return { type: 'move', from: 's', to: `w${pileOrder(s)[0]}` };
}

// テストから中の関数を確かめられるようにする
export const _internals = { fromGame, flush, waitOf, pileOrder };
