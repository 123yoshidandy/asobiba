/**
 * 分かれ目の調べ方（DOM に依存しない。乱数は使わない）
 * 距離の評価は当てにならないので、勝ち負けがはっきりした手（すぐつながる・つなぐ点が2つできる）だけを印にする
 * - 勝ちを逃した手：勝ち切る手があったのに打たなかった
 * - 負けになった手：打ったあと相手に勝ち切る手ができ、ほかに打てば防げた
 */

import { legalMoves, isConnected, coordName, geometryOf } from './rules.js';
import { candidates } from './engine.js';

export const THRESHOLD = 100000;
const COLOR_NAME = { 1: '赤', 2: '青' };
const DECIDED = 1000000;
const ALTERNATIVES = 12;

export function unsupported(view) {
    if (view.rex) return '逆ヘックスでは、分かれ目を調べません';
    return view.blind ? '目隠しでは、分かれ目を調べません' : null;
}

export function turningInfo(from, next) {
    const last = next.lastMove;
    if (!last || !(next.ply === from.ply + 1)) return null;
    const color = next.board[last.sq];
    return color ? { board: [...from.board], color, sq: last.sq } : null;
}

// color が置けばつながる空きマス
const winning = (board, color) => legalMoves(board).filter(sq => {
    board[sq] = color;
    const won = isConnected(board, color);
    board[sq] = 0;
    return won;
});

// color が sq に置いたあと：'win'・'loss'・'open'
export function outcome(board, sq, color) {
    const other = 3 - color;
    board[sq] = color;
    try {
        if (isConnected(board, color)) return 'win';
        if (winning(board, other).length) return 'loss';
        const mine = winning(board, color).length;
        if (mine >= 2) return 'win';
        if (mine === 1) return 'open';
        // 相手が次の1手で、つなぐ点を2つ作れるか
        for (const t of legalMoves(board)) {
            board[t] = other;
            const forked = winning(board, other).length >= 2;
            board[t] = 0;
            if (forked) return 'loss';
        }
        return 'open';
    } finally {
        board[sq] = 0;
    }
}

export function judgeAt({ board: cells, color, sq }) {
    const board = [...cells];
    const played = outcome(board, sq, color);
    const geo = geometryOf(board);
    const mark = (best, bestScore, score) => ({ seat: color, color, played: coordName(sq, geo), best: coordName(best, geo), to: best, bestScore, score });
    if (played !== 'win') {
        const direct = winning(board, color)[0];
        const forced = direct ?? legalMoves(board).find(s => {
            board[s] = color;
            const fork = winning(board, color).length >= 2 && !winning(board, 3 - color).length;
            board[s] = 0;
            return fork;
        });
        if (forced !== undefined) return mark(forced, DECIDED, 0);
    }
    if (played !== 'loss') return null;
    const safe = candidates(Int8Array.from(board), color, ALTERNATIVES).map(c => c.sq).find(s => s !== sq && outcome(board, s, color) !== 'loss');
    return safe === undefined ? null : mark(safe, 0, -DECIDED);
}

export function describe(mark) {
    return { who: COLOR_NAME[mark.color], played: mark.played, best: mark.best };
}
