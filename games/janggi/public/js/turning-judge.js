/**
 * 分かれ目の調べ方（DOM に依存しない。乱数は使わない）
 * CPU と同じ評価と読み（engine.js）で、決まった深さまで読み、指せる手すべてに点を付ける
 * 詰みや点の決着が見えた点は ±99000 より大きく、ふつうの評価（数百まで）とは turning-points.js が分けて扱う
 * 画面を止めないように、呼ぶのは Web Worker（turning-worker.js）
 */

import { analyze, MATE } from './engine.js';
import { CHO, HAN, SIDE_NAME, facing, pointsOf, pieceChar } from './rules.js';
import { coordName } from './game.js';

export const THRESHOLD = 60;   // 馬1つ分ほどの下がり方から
const DEPTH = 3;
const ACCEPT = MATE - 500;     // 王の向かい合いを受けて、点で決める

export function unsupported() {
    return null;
}

export function turningInfo(from, next) {
    const last = next.lastMove;
    if (!last) return null;
    const move = last.pass ? { pass: true } : { from: last.from, to: last.to };
    return { board: [...from.board], side: from.current === from.choSeat ? CHO : HAN, seat: from.current, ...move };
}

export function judgeAt({ board, side, seat, from, to, pass }) {
    const bikjang = facing(board);
    const points = bikjang ? pointsOf(board) : null;
    const canWin = bikjang && points[side] > points[1 - side];
    // ふつうに休んだ手は調べない
    if (pass && !bikjang) return null;
    const { scored } = analyze(board, side, { depth: DEPTH });
    const name = (m) => `${pieceChar(board[m.from])} ${coordName(m.from)}→${coordName(m.to)}`;
    const top = canWin || !scored.length ? null : scored[0];
    const played = pass
        ? { text: '受け', score: canWin ? ACCEPT : -ACCEPT }
        : scored.filter(m => m.from === from && m.to === to).map(m => ({ text: name(m), score: m.score }))[0];
    if (!played || (!top && !canWin)) return null;
    return {
        seat, side, played: played.text,
        best: top ? name(top) : '受け',
        from: top?.from ?? null, to: top?.to ?? null,
        bestScore: top ? top.score : ACCEPT,
        score: played.score
    };
}

export function describe(mark) {
    return { who: SIDE_NAME[mark.side], played: mark.played, best: mark.best };
}
