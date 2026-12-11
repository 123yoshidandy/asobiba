/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・取り除ける石・動かせる手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。動ける手の数の差で評価し、深さと節の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど動かせる手からの無作為（読まない）。2割だけ、1手読みで指す。1手で勝てるなら勝つ
 * - ふつう：2手読み。評価に迷いを足す
 * - つよい：深さ12まで深めながら読む（節は 40万まで）。迷いなし
 * 最初の2手（石の取り除き）は、取り除いたあとの局面を同じ強さで読んで選ぶ（やさしいは無作為）
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { sideOfSeat, replyRemovals, EMPTY } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 4, sensible: 0.2 },
    normal: { depth: 2, noise: 2 },
    strong: { depth: 12, noise: 0, exact: false, nodeLimit: 400000, openDepth: 6, openNodes: 60000 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const sideOf = (view) => sideOfSeat(view.current, view.firstSeat ?? 0);

export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    return analyze(view.board, view.size, sideOf(view), { depth: opt.depth, exact: opt.exact ?? true, nodeLimit: opt.nodeLimit ?? Infinity });
}

// 動かす手 { from, to }（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    const pickRandom = () => {
        const m = view.moves[Math.floor(random() * view.moves.length)];
        return { from: m.from, to: m.to };
    };
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、動かせる手から無作為に選ぶ。ただし1手で勝てる手があれば打つ
        const { scored } = analyze(view.board, view.size, sideOf(view), { depth: 1 });
        const win = scored.find(s => s.score >= WIN / 2);
        return win ? { from: win.from, to: win.to } : pickRandom();
    }
    const { scored } = think(view, level);
    if (!scored.length) return pickRandom();
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ from, to, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = { from, to };
        }
    });
    return best;
}

// 取り除く石（最初の2手）。取り除いたあとの局面を読んで、手番の側が有利になるものを選ぶ
export function chooseRemoval(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    const options = view.removable ?? [];
    if (!options.length) return null;
    if (level === 'easy') return options[Math.floor(random() * options.length)];
    const depth = opt.openDepth ?? opt.depth;
    const nodeLimit = opt.openNodes ?? Infinity;
    const n = view.size;
    // 黒（先に動かす側）が動く局面の、黒から見た点
    const valueForFirst = (board) => {
        const { scored } = analyze(board, n, 1, { depth, exact: false, nodeLimit });
        return scored.length ? Math.max(...scored.map(s => s.score)) : -WIN;
    };
    const scoreOf = (sq) => {
        const board = [...view.board];
        board[sq] = EMPTY;
        if (view.phase === 'open2') return -valueForFirst(board);
        // 黒の取り除き：白は、空いたマスの隣の白の石から、黒に不利なものを選ぶ
        const replies = replyRemovals(board, sq, n);
        if (!replies.length) return WIN;
        return Math.min(...replies.map(r => {
            const b2 = [...board];
            b2[r] = EMPTY;
            return valueForFirst(b2);
        }));
    };
    let best = options[0];
    let bestScore = -Infinity;
    options.forEach(sq => {
        const value = scoreOf(sq) + random() * (opt.noise ?? 0);
        if (value > bestScore) {
            bestScore = value;
            best = sq;
        }
    });
    
    return best;
}

export function decide(view, level = 'normal') {
    if (view.phase === 'open1' || view.phase === 'open2') {
        const sq = chooseRemoval(view, level);
        return sq === null ? null : { type: 'remove', sq };
    }
    const move = chooseMove(view, level);
    return move ? { type: 'move', from: move.from, to: move.to } : null;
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
    if (fallback) return game.applyCommand(seat, { type: 'move', from: fallback.from, to: fallback.to });
    const sq = view.removable[0];
    return sq !== undefined && game.applyCommand(seat, { type: 'remove', sq });
}
