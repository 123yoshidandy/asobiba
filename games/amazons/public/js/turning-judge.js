/**
 * 分かれ目の調べ方（DOM に依存しない。乱数は使わない）
 * CPU と同じ評価（engine.js の領域の数え方）で、打った手と、よさそうな手の候補を、相手の一番の返しまで読んで比べる
 * 相手を閉じ込めた・閉じ込められる手は ±100000 で、ふつうの評価とは turning-points.js が分けて扱う
 * 画面を止めないように、呼ぶのは Web Worker（turning-worker.js）
 */

import { analyze, evaluate, geom, toBoard, WIN } from './engine.js';
import { colorOf, other, played as playedBoard, coordName, COLOR_NAME } from './rules.js';

export const THRESHOLD = 20;   // 領域の点が、おおよそ10マス分下がった手から
const CANDIDATES = 10;                       // 打った手のほかに、返しまで読む手の数
const LIST = { depth: 1, rootQueens: 12 };   // 候補の手を挙げる読み
const REPLY = { depth: 1, rootQueens: 10 };   // 相手の返しの読み

export function unsupported() {
    return null;
}

export function turningInfo(from, next) {
    const last = next.lastMove;
    if (!last || last.arrow === undefined) return null;
    const move = { from: last.from, to: last.to, arrow: last.arrow };
    return { board: [...from.board], size: from.size, color: colorOf(from.current, from.firstSeat ?? 0), seat: from.current, move };
}

// move を打ったあと、相手が一番よい返しをしたときの、color から見た点
function after(board, size, color, { from, to, arrow }) {
    const next = playedBoard(board, from, to, arrow);
    const reply = analyze(next, size, other(color), REPLY).scored[0];
    if (reply) return -reply.score;
    // 相手は動かせない（打った側の勝ち）
    return Math.max(WIN, evaluate(geom(size), toBoard(next), color, other(color)));
}

export function judgeAt({ board, size, color, seat, move }) {
    const list = analyze(board, size, color, LIST).scored.slice(0, CANDIDATES);
    const score = after(board, size, color, move);
    let best = { ...move, score };
    for (const m of list) {
        const value = after(board, size, color, m);
        if (value > best.score) best = { from: m.from, to: m.to, arrow: m.arrow, score: value };
    }
    const name = (m) => `${coordName(m.from, size)}→${coordName(m.to, size)}（矢 ${coordName(m.arrow, size)}）`;
    return { seat, color, played: name(move), best: name(best), from: best.from, to: best.to, arrow: best.arrow, bestScore: best.score, score };
}

export function describe(mark) {
    return { who: COLOR_NAME[mark.color], played: mark.played, best: mark.best };
}
