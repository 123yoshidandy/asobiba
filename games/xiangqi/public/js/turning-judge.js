/**
 * 分かれ目の調べ方（DOM に依存しない。乱数は使わない）
 * CPU と同じ評価と読み（engine.js）で、決まった深さまで読み、指せる手すべてに点を付ける
 * 詰みが見えた点は ±99000 より大きく、ふつうの評価（数百まで）とは turning-points.js が分けて扱う
 * 画面を止めないように、呼ぶのは Web Worker（turning-worker.js）
 */

import { analyze } from './engine.js';
import { RED, BLACK, SIDE_NAME, pieceChar, coordName } from './rules.js';

export const THRESHOLD = 35;   // 馬1つ分に近い下がり方から
const DEPTH = 3;

// 伏せ駒は、CPU の読みが裏の駒を期待値で数えるので、手の良し悪しを言えない
export function unsupported(view) {
    return view.hidden ? 'この遊び方では、分かれ目を調べません' : null;
}

export function turningInfo(from, next) {
    const last = next.lastMove;
    if (!last || last.from === undefined || from.hidden) return null;
    return { board: [...from.board], side: from.current === from.redSeat ? RED : BLACK, seat: from.current, from: last.from, to: last.to };
}

export function judgeAt({ board, side, seat, from, to }) {
    const { scored } = analyze(board, side, { depth: DEPTH });
    const played = scored.find(m => m.from === from && m.to === to);
    if (!played) return null;
    const best = scored[0];
    const name = (m) => `${pieceChar(board[m.from])} ${coordName(m.from)}→${coordName(m.to)}`;
    return { seat, side, played: name(played), best: name(best), from: best.from, to: best.to, bestScore: best.score, score: played.score };
}

export function describe(mark) {
    return { who: SIDE_NAME[mark.side], played: mark.played, best: mark.best };
}
