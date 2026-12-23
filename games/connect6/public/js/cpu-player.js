/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・置く石の数。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。窓の評価と、石2個の組の候補を絞った読み。深さと節の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど（8割）は、石の近くの空きマスに無作為に2個。2割だけ、1手読みで指す。1手で勝てるなら勝つ
 * - ふつう：1手読み（自分の2個の置き方を、評価で比べる）に、迷いを足す。ただし、多くの手番は読まずに、石の近くに無作為に置く（相手の「勝てる窓」はふさぐが、ときどき見落とす）。勝てるときは必ず勝つ
 * - つよい：自分・相手・自分の3手を、節 2万まで読む。迷いなし
 * 最初の1個は、黒は盤の中央（やさしいは、中央のまわりの無作為）
 * スワップ（view.swap）：後手のとき、黒の最初の1個が中央に近ければ（中央から盤の幅の1/5以内）色を入れ替える。
 *   先手のときは、中央を避けて斜めにずらした点に置く
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, topCells, winningCells, WIN } from './engine.js';
import { sideOfSeat, centerOf, rowOf, colOf, cellOf } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 30, sensible: 0.2, root: [5, 3], inner: [3, 2] },
    // slip：読まずに、石の近くの2マスを無作為に置く割合（相手の勝てる窓はふさぐ）。miss：そのとき、勝てる窓を見落とす割合
    normal: { depth: 1, noise: 25, slip: 0.7, miss: 0.07, root: [8, 6], inner: [5, 4] },
    strong: { depth: 3, noise: 0, exact: false, nodeLimit: 20000, root: [12, 8], inner: [8, 5] }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

// スワップで、黒の最初の1個が中央に近い（黒が有利そうな）か
export function isStrongOpening(sq, n) {
    const center = centerOf(n);
    return Math.max(Math.abs(rowOf(sq, n) - rowOf(center, n)), Math.abs(colOf(sq, n) - colOf(center, n))) <= Math.floor(n / 5);
}

// スワップのとき、先手の CPU が置く最初の1個（中央から斜めに、有利と見なす範囲のすぐ外）
export function swapOpening(n) {
    const center = centerOf(n);
    const d = Math.floor(n / 5) + 1;
    return cellOf(rowOf(center, n) + d, colOf(center, n) + d, n);
}

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const sideOf = (view) => sideOfSeat(view.current, view.firstSeat ?? 0);

// 石の近くの空きマス（盤がからなら中央）から無作為に count 個
function randomNear(view, side, count, random) {
    const pool = topCells(view.board, view.size, side, 40);
    const chosen = [];
    while (chosen.length < count && pool.length) chosen.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    return chosen;
}

// 最初の1個：黒は中央。やさしいは、中央のまわりの無作為
function firstStone(view, level, random) {
    const n = view.size;
    const center = centerOf(n);
    if (level !== 'easy') return center;
    const r = rowOf(center, n) + Math.floor(random() * 5) - 2;
    const c = colOf(center, n) + Math.floor(random() * 5) - 2;
    return cellOf(r, c, n);
}

const emptyCells = (board) => board.map((v, i) => (v === 0 ? i : -1)).filter(i => i >= 0);

// 見落とし：読まずに置く2マス（読んで置くときは null）。相手に勝てる窓があれば、その空きを先に埋め（ときどき見落とす）、残りは石の近くから無作為に置く
function slipStones(view, side, opt, random) {
    const board = [...view.board];
    const pair = [];
    const miss = random() < (opt.miss ?? 0);   // 相手の勝てる窓を見落とす
    while (pair.length < 2) {
        const threat = miss ? null : winningCells(board, view.size, 3 - side);
        const pool = threat ?? topCells(board, view.size, side, 40);
        if (!pool.length) return null;
        const sq = pool[Math.floor(random() * pool.length)];
        pair.push(sq);
        board[sq] = side;
    }
    // ふさぎきれなければ、読んで置く
    return !miss && winningCells(board, view.size, 3 - side) ? null : pair;
}

// 置く石のマスの並び（view.need 個）。なければ null
export function chooseStones(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    const side = sideOf(view);
    const n = view.size;
    if (view.need <= 0) return null;
    if (view.need === 1) {
        if (!view.board.some(v => v !== 0)) return [firstStone(view, level, random)];
        const top = topCells(view.board, n, side, 1);
        return [top.length ? top[0] : emptyCells(view.board)[0]];
    }
    // 1回で勝てるなら、必ず勝つ
    const win = winningCells(view.board, n, side);
    if (win) return win;
    if (level === 'easy' && random() >= opt.sensible) {
        const pair = randomNear(view, side, 2, random);
        if (pair.length === 2) return pair;
    }
    if (opt.slip && random() < opt.slip) {
        const pair = slipStones(view, side, opt, random);
        if (pair) return pair;
    }
    const { scored } = analyze(view.board, n, side, opt);
    if (!scored.length) {
        const pair = randomNear(view, side, 2, random);
        return pair.length === 2 ? pair : emptyCells(view.board).slice(0, 2);
    }
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ sqs, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = sqs;
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    if (view.canSwap && view.lastMove?.sqs?.length && isStrongOpening(view.lastMove.sqs[0], view.size)) return { type: 'swap' };
    if (view.swap && view.need === 1 && !view.board.some(v => v !== 0)) return { type: 'place', sqs: [swapOpening(view.size)] };
    const sqs = chooseStones(view, level);
    return sqs ? { type: 'place', sqs: [...sqs] } : null;
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手（石を置き終えるまで）打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    // 決められなかったときは、空きマスの先頭から置く
    const sqs = emptyCells(game.board).slice(0, view.need);
    return sqs.length === view.need && game.applyCommand(seat, { type: 'place', sqs });
}
