/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（評価と読みは engine.js。領域の評価で候補の手を絞り、深さと評価した回数で打ち切る。時間は使わない）
 * - やさしい：ほとんど、動かせる女王・動き先・矢の先の無作為（読まない）。1割ほどだけ、1手読みで指す
 * - ふつう：1手読み。動き先と矢の先の候補を評価して一番よい手を選ぶ（相手の返しは読まない）。小さな迷いを足す
 * - つよい：数手読み（自分・相手・自分）。評価の高い手だけを深く読む。1手 1 秒ほどまで
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN, encodeMove } from './engine.js';
import { colorOf, other, queensOf, slideTargets, arrowTargets, movableQueens, legalMoves, hasMove, played, rowOf, colOf, cellOf, DIRS, EMPTY } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, rootQueens: 6, noise: 30, sensible: 0.1 },
    // slip：評価を使わず、無作為の手を指す割合
    normal: { depth: 1, rootQueens: 12, noise: 1.5, slip: 0.66 },
    // endgame：空きマスが少なくなったら、手が少ないので、深く読む
    strong: { depth: 3, rootQueens: 14, rootLimit: 14, widths: { 2: 10 }, queens: { 2: 10, 1: 10 }, noise: 0, budget: 100000,
        endgame: { empties: 36, depth: 5, widths: { 4: 8, 3: 8, 2: 8 }, queens: { 4: 8, 3: 8, 2: 8, 1: 8 }, rootQueens: 14, rootLimit: 14 } }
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
    let opt = LEVELS[normalizeLevel(level)];
    const { endgame } = opt;
    if (endgame && view.board.filter(v => v === 0).length <= endgame.empties) opt = { ...opt, ...endgame };
    return analyze(view.board, view.size, colorOf(view.current, view.firstSeat ?? 0), opt);
}

// 無作為の手：動かせる女王 → 動き先 → 矢の先
export function randomMove(view, random) {
    const n = view.size;
    const color = colorOf(view.current, view.firstSeat ?? 0);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const from = pick(movableQueens(view.board, n, color));
    if (from === undefined) return null;
    const to = pick(slideTargets(view.board, n, from));
    const arrow = pick(arrowTargets(view.board, n, from, to));
    return { from, to, arrow };
}

// その色の女王に接している、空きマスの数。1手で塞げるのは動き先と矢の2マスなので、2以下のときだけ閉じ込められる
function breathing(board, n, color) {
    const found = new Set();
    for (const q of queensOf(board, color)) {
        for (const [dr, dc] of DIRS) {
            const r = rowOf(q, n) + dr;
            const c = colOf(q, n) + dc;
            if (r >= 0 && r < n && c >= 0 && c < n && board[cellOf(r, c, n)] === EMPTY) found.add(cellOf(r, c, n));
        }
    }
    return found.size;
}

// color の、相手を1手で閉じ込める手（なければ undefined）
function trapMove(board, n, color) {
    const foe = other(color);
    if (breathing(board, n, foe) > 2) return undefined;
    return legalMoves(board, n, color).find(m => !hasMove(played(board, m.from, m.to, m.arrow), n, foe));
}

// 見落とし：次にすぐ閉じ込められない手を、無作為に選ぶ（見つからなければ null）
function slipMove(view, random) {
    const n = view.size;
    const color = colorOf(view.current, view.firstSeat ?? 0);
    for (let i = 0; i < 8; i++) {
        const move = randomMove(view, random);
        if (!move) return null;
        if (!trapMove(played(view.board, move.from, move.to, move.arrow), n, other(color))) return move;
    }
    return null;
}

// 打つ手 { from, to, arrow }（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (level === 'easy' && random() >= opt.sensible) return randomMove(view, random);
    if (opt.slip) {
        // 1手で勝てる手は必ず打ち、そのほかはときどき見落とす
        const slipped = trapMove(view.board, view.size, colorOf(view.current, view.firstSeat ?? 0))
            ?? (random() < opt.slip ? slipMove(view, random) : null);
        if (slipped) return slipped;
    }
    const { scored } = think(view, level);
    if (!scored.length) return randomMove(view, random);
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ from, to, arrow, score, code }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0)) - (decided ? 0 : code * 1e-12);
        if (value > bestScore) {
            bestScore = value;
            best = { from, to, arrow };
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
    const fallback = randomMove(view, cpuRandom(view));
    return fallback !== null && game.applyCommand(seat, { type: 'move', ...fallback });
}

export { encodeMove, queensOf };
