/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・各席のゴール・最近の手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（評価と読みは engine.js。時間は使わない）
 * - やさしい：ほとんど、動かせる手から無作為（駒をひとつ選んで、その駒の行ける先のひとつへ）。1割強だけ、前進量の大きい手に大きな迷いを足して指す
 * - ふつう：1手読み。駒の前進量が一番増える手（飛べるだけ飛ぶ）に、小さな迷いを足す
 * - つよい：前進量に、次の自分の手（ジャンプ連鎖のかけ橋が残るか）と、次の席の返しを入れて選ぶ。遅れた駒を取り残さない
 * 同じ動きの繰り返し（さっき動かした駒を戻す手）には、どの強さでも罰を付けて、試合が進まなくなるのを防ぐ
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze } from './engine.js';
import { legalMoves } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { noise: 12, sensible: 0.12 },
    normal: { noise: 0.6 },
    strong: { depth: 4, beam: 8, gamma: 0.7, reply: 0.3, noise: 0.05 }
};
// やさしいは、長引くと前進の手を少しずつ増やす（でたらめのままだと終わらないため）。after：1人あたりこの手数から、ramp：この手数をかけて、すべて迷いの小さい前進の手になる
export const EASY_PUSH = { after: 60, ramp: 120, noise: 1.5 };
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

export function think(view, level = 'normal') {
    return analyze(view, LEVELS[normalizeLevel(level)]);
}

// 打つ手（{ from, to, path }。打てなければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    let opt = LEVELS[level];
    const random = cpuRandom(view);
    const push = level === 'easy' ? Math.min(1, Math.max(0, (view.ply / view.count - EASY_PUSH.after) / EASY_PUSH.ramp)) : 0;
    if (push > 0 && random() < push) {
        opt = { noise: EASY_PUSH.noise }; // ふつうより迷う1手読み
    } else if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、駒をひとつ選び、その駒の行ける先のひとつへ
        const moves = legalMoves(Int8Array.from(view.board), view.current, view.longJump);
        if (!moves.length) return null;
        const from = moves[Math.floor(random() * moves.length)].from;
        const mine = moves.filter(m => m.from === from);
        return mine[Math.floor(random() * mine.length)];
    }
    const scored = think(view, level);
    if (!scored.length) return null;
    let best = null;
    let bestScore = -Infinity;
    for (const m of scored) {
        const value = m.score + random() * (opt.noise ?? 0);
        if (value > bestScore) {
            bestScore = value;
            best = m;
        }
    }
    return best;
}

export function decide(view, level = 'normal') {
    const move = chooseMove(view, level);
    return move ? { type: 'move', path: move.path } : null;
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
    const fallback = game.moves(seat)[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', path: fallback.path });
}
