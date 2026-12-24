/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・送り先。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。時間ではなく、手数・回数で打ち切る）
 * - やさしい：ほとんど打てるマスからの無作為（読まない）。1割強だけ、ふつうと同じ手を指す
 * - ふつう：2手読み（自分の手と相手の返し）。小盤を取る・相手に取られない・相手に好きな小盤を選ばせない、が評価で出る。小さな迷いを足す
 * - つよい：モンテカルロ木探索（ランダムに最後まで打つ試合を MCTS_ITERATIONS 回）。一手で勝てるときは、それを打つ
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { fromCells, scoreMoves, mcts } from './engine.js';
import { markOf } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { sensible: 0.12, noise: 0 },
    // slip：読みの点を使わず、相手にすぐ勝たれない所へ無作為に置く割合
    normal: { noise: 3, slip: 0.5 },
    strong: { iterations: 40000 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.cells.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const stateOf = (view) => fromCells(view.cells, markOf(view.current, view.xSeat ?? 0), view.forced ?? -1, view.rule, view.owners);

// 候補の手の点を出す。{ scored: [{ sq, score }], nodes }（強さによって、点の意味は違う：ふつう＝評価値、つよい＝勝率）
export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const state = stateOf(view);
    if (level === 'strong') return mcts(state, LEVELS.strong.iterations, cpuRandom(view));
    const scored = scoreMoves(state, 2);
    return { scored, nodes: scored.length };
}

// 打つマス（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、打てるマスから無作為に選ぶ
        return view.moves[Math.floor(random() * view.moves.length)];
    }
    if (level === 'strong') {
        const { scored } = mcts(stateOf(view), opt.iterations, random);
        return scored[0]?.sq ?? view.moves[0];
    }
    const { scored } = think(view, 'normal');
    if (!scored.length) return view.moves[0];
    // 見落とし（やさしいの読む手には入れない）。大盤が取れるときは取り、相手にすぐ取られない所から無作為に
    if (level === 'normal' && opt.slip && !scored.some(s => s.score > 50000) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -50000);
        if (safe.length) return safe[Math.floor(random() * safe.length)].sq;
    }
    let best = null;
    let bestScore = -Infinity;
    const noise = level === 'easy' ? LEVELS.normal.noise : opt.noise;
    scored.forEach(({ sq, score }) => {
        const decided = Math.abs(score) > 50000;
        const value = score + (decided ? 0 : random() * noise);
        if (value > bestScore) {
            bestScore = value;
            best = sq;
        }
    });
    return best;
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
