/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・取った組・置けるマス。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。並びと挟みの評価を、深さと候補の数で打ち切って読む。時間は使わない）
 * - やさしい：ほとんど（約99%）は、石の近くの空きマスからの無作為（読まない）。残りだけ、ふつうと同じ読みで指す
 * - ふつう：2手読み（自分・相手）。評価の近い手の中から、小さな迷いで選ぶ。ただし、ときどき読まずに、すぐには負けないマスに置く
 * - つよい：4手読み（自分・相手・自分・相手）。候補は価値の高い上位だけ（深さごとに 12・10・8・6）
 * 先手の1手目は中央。制限ルールの2手目は、置ける範囲から選ぶ
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { colorOf, capturesAt, lineThrough, WIN_PAIRS, BLACK, WHITE } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 2, rootLimit: 10, breadth: { 1: 8 }, noise: 20, sensible: 0.008 },
    // slip：読まずに、石の近くの、すぐには負けないマスから無作為に置く割合
    normal: { depth: 2, rootLimit: 10, breadth: { 1: 8 }, noise: 20, slip: 0.6 },
    strong: { depth: 5, rootLimit: 12, breadth: { 4: 10, 3: 8, 2: 7, 1: 6 }, noise: 0 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

// 取った組を、色ごとの並び（[_, 黒, 白]）にする
const capsOf = (view) => {
    const blackSeat = view.blackSeat ?? 0;
    return [0, view.pairs?.[blackSeat] ?? 0, view.pairs?.[1 - blackSeat] ?? 0];
};

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    const color = colorOf(view.current, view.blackSeat ?? 0);
    return analyze(view.board, color, { caps: capsOf(view), ply: view.ply, restrict: view.restrict ?? 'none' }, opt);
}

// color（取った組 pairs）が sq に置くと勝つか（5つ並ぶか、5組目が取れる）
function winsAt(board, sq, color, pairs) {
    if (pairs + capturesAt(board, sq, color).length / 2 >= WIN_PAIRS) return true;
    const next = [...board];
    next[sq] = color;
    return Boolean(lineThrough(next, sq, color));
}

const nearStone = (board, sq) => board.some((s, t) => s && Math.abs(Math.floor(t / 19) - Math.floor(sq / 19)) <= 2 && Math.abs((t % 19) - (sq % 19)) <= 2);

// 見落とし：読まずに置くマス（読んで置くときは null）。1手で勝てるときは読み、置いた直後に相手が勝てるマスは選ばない
function slipMove(view, moves, random) {
    const color = colorOf(view.current, view.blackSeat ?? 0);
    const caps = capsOf(view);
    if (moves.some(sq => winsAt(view.board, sq, color, caps[color]))) return null;
    const pool = moves.filter(sq => nearStone(view.board, sq));
    while (pool.length) {
        const [sq] = pool.splice(Math.floor(random() * pool.length), 1);
        const taken = capturesAt(view.board, sq, color);
        const board = [...view.board];
        board[sq] = color;
        taken.forEach(t => { board[t] = 0; });
        const foe = 3 - color;
        if (!board.some((s, t) => !s && nearStone(board, t) && winsAt(board, t, foe, caps[foe]))) return sq;
    }
    return null;
}

// 置くマス（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    const moves = view.moves ?? [];
    if (!moves.length) return null;
    const allowed = new Set(moves);
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、石の近くの空きマスから無作為に選ぶ（石がなければ置けるところから）
        const near = moves.filter(sq => nearStone(view.board, sq));
        const pool = near.length ? near : moves;
        return pool[Math.floor(random() * pool.length)];
    }
    if (opt.slip && random() < opt.slip) {
        const sq = slipMove(view, moves, random);
        if (sq !== null) return sq;
    }
    const { scored } = think(view, level);
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ sq, score }) => {
        if (!allowed.has(sq)) return;
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = sq;
        }
    });
    return best ?? moves[0];
}

export function decide(view, level = 'normal') {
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

export { BLACK, WHITE };
