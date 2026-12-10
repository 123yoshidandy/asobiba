/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。5つ並びの窓の点で評価し、深さと候補の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど、空きマスと回し方の無作為（読まない）。1割強だけ、1手読みで点の大きな迷いを足して指す
 * - ふつう：1手読み。置いて回したあとの盤を評価して一番よい手を選ぶ（自分の勝ちは逃さず、相手の並びの芽は摘む）。小さな迷いを足す。相手の返しは読まない
 * - つよい：4手読み（自分・相手・自分・相手）。上位の候補だけを深く読み、相手の5つ並びを回して崩す手や、2段構えの狙いも見る。1手 0.3 秒ほど
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN, encodeMove } from './engine.js';
import { colorOf, legalMoves, DIRS } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 40, sensible: 0.12 },
    normal: { depth: 1, noise: 6 },
    strong: { depth: 4, rootLimit: 50, breadth: { 3: 16, 2: 11 }, noise: 0 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    return analyze(view.board, colorOf(view.current, view.firstSeat ?? 0), opt);
}

// 打つ手 { sq, quad, dir }（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    const moves = view.moves ?? legalMoves(view.board);
    if (!moves.length) return null;
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、空きマスと回し方を無作為に選ぶ
        return { sq: moves[Math.floor(random() * moves.length)], quad: Math.floor(random() * 4), dir: DIRS[Math.floor(random() * 2)] };
    }
    const { scored } = think(view, level);
    if (!scored.length) return { sq: moves[0], quad: 0, dir: 'cw' };
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ sq, quad, dir, score, code }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0)) - (decided ? 0 : code * 1e-9);
        if (value > bestScore) {
            bestScore = value;
            best = { sq, quad, dir };
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    const move = chooseMove(view, level);
    return move === null ? null : { type: 'move', ...move };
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
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', sq: fallback, quad: 0, dir: 'cw' });
}

export { encodeMove };
