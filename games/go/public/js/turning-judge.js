/**
 * 分かれ目の調べ方（DOM に依存しない）。CPU と同じ読み（engine.js）で、決まった回数のプレイアウトまで読んで勝率にする
 * 勝率は当てにならないことがあるので、9路で、序盤を過ぎてから、勝率が大きく下がった手だけを印にする（勝負がついた局面・直前に取られた点は出さない）
 */

import { search, boardSeed } from './engine.js';
import { tryMove, sqName, COLOR_NAME } from './rules.js';

export const THRESHOLD = 150;     // 勝率の下がり（千分率）
const PLAYOUTS = { find: 2500, check: 2000 };
const MIN_MOVE = 8;
const DECIDED_RATE = 0.92;

export function unsupported(view) {
    if (view.size !== 9) return '分かれ目を調べるのは9路だけです';
    const { capture, double, phantom } = view.options;
    return capture || double || phantom ? 'この遊び方では、分かれ目を調べません' : null;
}

export function turningInfo(from, next) {
    const sq = next.lastMove?.sq;
    if (!(sq >= 0) || next.moveNumber !== from.moveNumber + 1 || from.moveNumber < MIN_MOVE) return null;
    const color = next.board[sq];
    if (!color) return null;
    const taken = from.lastMove?.captured;
    return {
        board: [...from.board], size: from.size, color, sq, komi: from.options.komi, torus: Boolean(from.options.torus),
        placed: from.placed ? [...from.placed] : [0, 0, 0], prisoners: { ...from.prisoners }, moveNumber: from.moveNumber,
        retake: taken?.length === 1 ? taken[0] : -1
    };
}

const read = (info, board, toPlay, extra, playouts) => search({
    board, size: info.size, toPlay, komi: info.komi, torus: info.torus, placed: info.placed, passes: 0, ply: info.moveNumber,
    captured: [0, info.prisoners[1], info.prisoners[2]], ko: -1, lastMove: -1, ...extra
}, { playouts, seed: boardSeed(board, info.moveNumber * 7 + toPlay), maxMs: Infinity, allowPass: false });

export function judgeAt(info) {
    const { board, size, color, sq, torus, retake } = info;
    const best = read(info, board, color, {}, PLAYOUTS.find).move;
    if (best < 0 || best === sq || best === retake) return null;
    // 打ったあとの相手の番を読み、打った側の勝率にする
    const rate = (move) => {
        const after = tryMove(board, size, move, color, -1, torus);
        if (!after.ok) return null;
        const prisoners = { ...info.prisoners, [color]: info.prisoners[color] + after.captured.length };
        return 1 - read({ ...info, prisoners, moveNumber: info.moveNumber + 1 }, after.board, 3 - color, { ko: after.ko, lastMove: move }, PLAYOUTS.check).winrate;
    };
    const top = rate(best);
    const played = rate(sq);
    if (top === null || played === null) return null;
    if (Math.min(top, played) > DECIDED_RATE || Math.max(top, played) < 1 - DECIDED_RATE) return null;
    return { seat: color, color, played: sqName(sq, size), best: sqName(best, size), to: best, bestScore: Math.round(top * 1000), score: Math.round(played * 1000) };
}

export function describe(mark) {
    return { who: COLOR_NAME[mark.color], played: mark.played, best: mark.best };
}
