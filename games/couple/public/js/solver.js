/**
 * カップルのソルバー（DOM に触れない。時刻は使わず、難しさの判定の乱数はシード付き）
 *
 * 山札の並びも見たうえで、全部取りきるまでの手順を深さ優先で探す
 * - 勝ち負けに関わるのはランクだけ（スートは関係しない）ので、札はランクだけで扱う
 * - 調べた局面の数（maxNodes）で打ち切る。時間ではなく数で区切るので、どの端末でも同じ結果になる
 * - 一度調べた局面は、鍵（場のランクと山札の残り枚数）で覚えて調べ直さない
 * - 手の順：今の札で場の札を取る → 場の札どうしを取る → 今の札を置く（置くセルは、場の札の邪魔にならない順）
 * - 「1番手の手から外れてよい回数」を段階的に増やして探す（制限つきの探索）
 *
 * solve(game, { maxNodes }) → { status: 'solved' | 'unsolvable' | 'unknown', commands, nodes }
 *   solved     取りきれる。commands は game から上がりまでの操作の列（game.js の applyCommand にそのまま通せる）
 *   unsolvable 調べ尽くして、取りきれないと分かった
 *   unknown    打ち切りまでに決まらなかった
 */

import { CELLS, NEIGHBORS, rankOf, createGame, mixSeed, pairCommand } from './game.js';
import { createRandom, randomInt } from './random.js';

export const DEFAULT_MAX_NODES = 300000;
// 「解ける配置だけ」で、1つの配置を調べる上限と、調べる配置の数の上限
export const SELECT_MAX_NODES = 30000;
export const SELECT_MAX_TRIES = 40;

const EMPTY = -1;

// game.js の局面を、ソルバーの局面に直す
function fromGame(game) {
    return {
        field: Int8Array.from(game.field, card => (card === null ? EMPTY : rankOf(card))),
        stock: game.stock.map(rankOf),
        n: game.stock.length // 山札の残り（stock の先頭から n 枚。一番上は stock[n - 1]）
    };
}

const copy = (s) => ({ field: s.field.slice(), stock: s.stock, n: s.n });

const keyOf = (s) => `${s.n}|${String.fromCharCode(...Array.from(s.field, rank => 66 + rank))}`;

const isWon = (s) => s.n === 0 && s.field.every(rank => rank === EMPTY);

const free = (s, cell) => s.field[cell] !== EMPTY && NEIGHBORS[cell].some(n => s.field[n] === EMPTY);

// 今の札を置くセルを、よさそうな順に並べる
function placeOrder(s) {
    const rank = s.stock[s.n - 1];
    const list = [];
    for (let cell = 0; cell < CELLS; cell++) {
        if (s.field[cell] !== EMPTY) continue;
        let score = 0;
        let freeAfter = false;
        let partner = 0;
        for (const nb of NEIGHBORS[cell]) {
            if (s.field[nb] === EMPTY) {
                freeAfter = true;
                continue;
            }
            // このセルが、となりの札の唯一の空きなら、置くと、その札が動かせなくなる
            if (NEIGHBORS[nb].filter(m => s.field[m] === EMPTY).length === 1) score += s.field[nb] === rank ? 1 : 3;
            if (s.field[nb] === rank) partner++;
        }
        if (!freeAfter) score += 4;
        score -= partner;
        list.push({ cell, score });
    }
    return list.sort((a, b) => a.score - b.score || a.cell - b.cell).map(item => item.cell);
}

// 今できる手を、調べる順に並べる（s は書き換えない）
function movesOf(s) {
    const moves = [];
    const rank = s.n > 0 ? s.stock[s.n - 1] : EMPTY;
    const freeCells = [];
    for (let cell = 0; cell < CELLS; cell++) if (free(s, cell)) freeCells.push(cell);
    if (rank !== EMPTY) {
        for (const cell of freeCells) if (s.field[cell] === rank) moves.push({ type: 'take', cell });
    }
    for (let i = 0; i < freeCells.length; i++) {
        for (let j = i + 1; j < freeCells.length; j++) {
            if (s.field[freeCells[i]] === s.field[freeCells[j]]) moves.push(pairCommand(freeCells[i], freeCells[j]));
        }
    }
    if (rank !== EMPTY) for (const cell of placeOrder(s)) moves.push({ type: 'place', cell });
    return moves;
}

function step(s, move) {
    const child = copy(s);
    if (move.type === 'pair') {
        child.field[move.a] = EMPTY;
        child.field[move.b] = EMPTY;
    } else if (move.type === 'take') {
        child.field[move.cell] = EMPTY;
        child.n--;
    } else {
        child.field[move.cell] = child.stock[child.n - 1];
        child.n--;
    }
    return child;
}

// 1番手の手から外れてよい回数の段階（最後は無制限＝すべての手）
const DISCREPANCY_STEPS = [0, 1, 2, 3, 5, 8, Infinity];

export function solve(game, { maxNodes = DEFAULT_MAX_NODES } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const commands = [];
    let nodes = 0;
    let aborted = false;

    // budget：あと何回、1番手でない手を選んでよいか。同じ局面は、より多い budget で調べ済みなら飛ばす
    const search = (root, limit) => {
        const seen = new Map();
        let pruned = false; // limit のせいで枝を切ったか（切っていなければ、調べ尽くしたことになる）
        const visit = (s, budget) => {
            if (isWon(s)) return true;
            const key = keyOf(s);
            if ((seen.get(key) ?? -1) >= budget) return false;
            seen.set(key, budget);
            if (++nodes > maxNodes) {
                aborted = true;
                return false;
            }
            const moves = movesOf(s);
            for (let c = 0; c < moves.length; c++) {
                if (c > budget) {
                    pruned = true;
                    break;
                }
                commands.push(moves[c]);
                if (visit(step(s, moves[c]), budget - c)) return true;
                commands.pop();
                if (aborted) return false;
            }
            return false;
        };
        const found = visit(fromGame(root), limit);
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
 * 画面は、1つごとに描画へ戻りながら回す。取りきれると分かった最初の候補で終わる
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

// シードから決まる、必ず解ける配置のシード（同じシードなら、どの端末でも同じ。オンラインの全員に同じ配牌を配るために使う）。計算は重いので覚える
const dealt = new Map();
export function solvableSeed(base) {
    let seed = dealt.get(base);
    if (seed === undefined) {
        seed = pickSolvableSeed(base);
        if (dealt.size > 200) dealt.clear();
        dealt.set(base, seed);
    }
    return seed;
}

// ---- 難しさ ----

/**
 * 難しさは、「読みなしの打ち手」が上がれた回数で決める（取れる組があれば、どれでもよいので取る。なければ、今の札をでたらめな空きに置く。待ったなし）
 * RATE_TRIALS 回のうち min〜max 回上がれた配置を使う。打ち手はシード付きの乱数で、回数で打ち切るので、どの端末でも同じ配置になる
 */
export const DIFFICULTIES = [
    { id: 'easy', label: 'やさしい', min: 18, max: 20 },
    { id: 'normal', label: 'ふつう', min: 10, max: 17 },
    { id: 'hard', label: 'むずかしい', min: 0, max: 9 }
];
export const DEFAULT_DIFFICULTY = 'normal';
export const RATE_TRIALS = 20;
export const LEVEL_MAX_TRIES = 300;

export const normalizeDifficulty = (value) => (DIFFICULTIES.some(level => level.id === value) ? value : DEFAULT_DIFFICULTY);

// 読みなしで1回遊ぶ。上がれたら true
function playGreedy(start, random) {
    const s = copy(start);
    const moves = [];
    const empty = [];
    for (;;) {
        const rank = s.n > 0 ? s.stock[s.n - 1] : EMPTY;
        moves.length = 0;
        empty.length = 0;
        const freeByRank = []; // ランク → 空きに接しているセル
        let left = 0;
        for (let cell = 0; cell < CELLS; cell++) {
            if (s.field[cell] === EMPTY) {
                empty.push(cell);
                continue;
            }
            left++;
            if (!free(s, cell)) continue;
            const r = s.field[cell];
            if (r === rank) moves.push({ type: 'take', cell });
            const mates = (freeByRank[r] ??= []);
            for (const other of mates) moves.push({ type: 'pair', a: other, b: cell });
            mates.push(cell);
        }
        if (!left && !s.n) return true;
        if (moves.length) {
            const move = moves[randomInt(random, moves.length)];
            if (move.type === 'take') s.n--;
            else s.field[move.b] = EMPTY;
            s.field[move.type === 'take' ? move.cell : move.a] = EMPTY;
        } else if (s.n && empty.length) {
            s.field[empty[randomInt(random, empty.length)]] = rank;
            s.n--;
        } else return false;
    }
}

/**
 * 配置 seed の、読みなしの打ち手の上がり回数が min〜max に入るか。外れると決まったところで打ち切る
 * 返り値：{ fits, won（1回でも上がれたか＝取りきれる配置） }
 */
export function rateDeal(seed, { min, max }, trials = RATE_TRIALS) {
    const start = fromGame(createGame({ seed }));
    const random = createRandom(mixSeed(seed, 0));
    let wins = 0;
    for (let i = 0; i < trials && wins <= max && wins + (trials - i) >= min; i++) {
        if (playGreedy(start, random)) wins++;
        if (wins >= min && wins + (trials - i - 1) <= max) break;
    }
    return { fits: wins >= min && wins <= max, won: wins > 0 };
}

/**
 * 難しさに合う配置を探すジェネレーター。1つ調べるたびに { seed, solved } を返し、solved（難しさに合い、取りきれる）で終わる
 * maxTries まで見つからなければ、難しさを問わない解ける配置にする（まず起きない）
 */
export function* levelCandidates(base, difficulty, { maxTries = LEVEL_MAX_TRIES, maxNodes = SELECT_MAX_NODES } = {}) {
    const level = DIFFICULTIES.find(item => item.id === normalizeDifficulty(difficulty));
    for (let index = 0; index < maxTries; index++) {
        const seed = mixSeed(base, index);
        const { fits, won } = rateDeal(seed, level);
        const solved = fits && (won || solve(createGame({ seed }), { maxNodes }).status === 'solved');
        yield { seed, solved };
        if (solved) return;
    }
    yield { seed: pickSolvableSeed(base), solved: true };
}

export function pickLevelSeed(base, difficulty, options) {
    for (const candidate of levelCandidates(base, difficulty, options)) if (candidate.solved) return candidate.seed;
    return pickSolvableSeed(base);
}

// pickLevelSeed の答えを覚える版（オンラインの再生は、手のたびに呼ぶ）
const leveled = new Map();
export function levelSeed(base, difficulty) {
    const key = `${base}:${difficulty}`;
    let seed = leveled.get(key);
    if (seed === undefined) {
        seed = pickLevelSeed(base, difficulty);
        if (leveled.size > 200) leveled.clear();
        leveled.set(key, seed);
    }
    return seed;
}

/**
 * ソルバーが最初に調べる手（手順が決まらないときのおすすめに使う）。なければ null
 */
export function firstChoice(game) {
    if (game.won) return null;
    return movesOf(fromGame(game))[0] ?? null;
}

// テストから中の関数を確かめられるようにする
export const _internals = { fromGame, movesOf, placeOrder, free };
