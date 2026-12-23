/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・スワップできるか。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。最短経路の距離の差で評価し、深さと候補の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど空きマスからの無作為（読まない）。1割強だけ、評価の高い手に点の大きな迷いを足して指す
 * - ふつう：1手読み。自分の2つの辺のつながりが一番進む手（相手の道を塞ぐ手も同じ評価で出る）を選び、小さな迷いを足す。ただし、多くの手は読まずに、道の近くのすぐには負けないマスから無作為に選ぶ
 * - つよい：4手読み（自分・相手・自分・相手）。候補は双方の最短経路に近いマスの上位だけ
 *
 * スワップ（ルールがあるとき）
 * - 後手のとき：1手目の石の有利さ（評価の差）が SWAP_LINE 以上ならスワップする。やさしいは、半分ほどの確率で気まぐれにする
 * - 先手のとき：スワップされない範囲で一番有利な1手目を選ぶ（中央の強い手は、スワップされて損をする）。スワップなしなら、中央
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, candidates, evaluate, WIN } from './engine.js';
import { RED, SIZE, cellOf, colorOf, legalMoves, isConnected } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 40, sensible: 0.12 },
    // slip：読まずに、道の近くの、すぐには負けないマスから無作為に置く割合
    normal: { depth: 1, noise: 2.5, slip: 0.85 },
    strong: { depth: 4, rootLimit: 12, breadth: { 4: 12, 3: 8, 2: 6 }, noise: 0 }
};
// スワップする1手目の有利さ（赤から見た評価の差）。これ以上なら、後手はスワップする
export const SWAP_LINE = 8;
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const CENTER = cellOf((SIZE - 1) / 2, (SIZE - 1) / 2);

// 赤の石が1つだけの盤で、その石の有利さ（赤から見た評価。青の番）
const advantageOf = (board) => evaluate(Int8Array.from(board), RED);

// スワップありの先手の1手目：有利さが SWAP_LINE 未満のマスのうち、一番有利なもの（同じ有利さなら、乱数で選ぶ）
function fairOpening(view, random) {
    const board = Int8Array.from(view.board);
    let best = -Infinity;
    let pool = [];
    for (const sq of legalMoves(board)) {
        board[sq] = RED;
        const adv = evaluate(board, RED);
        board[sq] = 0;
        if (adv >= SWAP_LINE) continue;
        if (adv > best) {
            best = adv;
            pool = [sq];
        } else if (adv === best) pool.push(sq);
    }
    return pool.length ? pool[Math.floor(random() * pool.length)] : CENTER;
}

export function shouldSwap(view, level = 'normal', random = cpuRandom(view)) {
    if (!view.canSwap) return false;
    if (normalizeLevel(level) === 'easy') return random() < 0.5;
    return advantageOf(view.board) >= SWAP_LINE;
}

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    return analyze(view.board, colorOf(view.current, view.redSeat ?? 0), opt);
}

// color が1手でつなげられるか
const canConnect = (board, color) => legalMoves(board).some(sq => {
    const next = [...board];
    next[sq] = color;
    return isConnected(next, color);
});

// 見落とし：読まずに置くマス（読んで置くときは null）。1手で勝てるときは読み、置いた直後に相手がつなげられるマスは選ばない
function slipMove(view, random) {
    const color = colorOf(view.current, view.redSeat ?? 0);
    if (canConnect(view.board, color)) return null;
    const pool = candidates(Int8Array.from(view.board), color, 40).map(c => c.sq);
    while (pool.length) {
        const [sq] = pool.splice(Math.floor(random() * pool.length), 1);
        const board = [...view.board];
        board[sq] = color;
        if (!canConnect(board, 3 - color)) return sq;
    }
    return null;
}

// 置くマス（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    if (view.ply === 0) return view.swapEnabled ? (level === 'easy' ? view.moves[Math.floor(random() * view.moves.length)] : fairOpening(view, random)) : CENTER;
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、空きマスから無作為に選ぶ
        return view.moves[Math.floor(random() * view.moves.length)];
    }
    if (opt.slip && random() < opt.slip) {
        const sq = slipMove(view, random);
        if (sq !== null) return sq;
    }
    const { scored } = think(view, level);
    if (!scored.length) return view.moves[0];
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ sq, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = sq;
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    if (view.canSwap && shouldSwap(view, level)) return { type: 'swap' };
    const sq = chooseMove(view, level);
    return sq === null ? null : { type: 'place', sq };
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'place', sq: fallback });
}
