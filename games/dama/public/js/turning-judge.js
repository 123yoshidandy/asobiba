/**
 * 分かれ目の調べ方（DOM に依存しない。乱数は使わない）
 * CPU と同じ評価と読み（engine.js）で、決まった深さ（と節の数の上限）まで読み、指せる手すべてに点を付ける
 * 勝ち負けが見えた点は ±99000 より大きく、ふつうの評価（駒1つが 100）とは turning-points.js が分けて扱う
 * 画面を止めないように、呼ぶのは Web Worker（turning-worker.js）
 */

import { analyze } from './engine.js';
import { SIDE_NAME, sideOfSeat, coordName } from './rules.js';

export const THRESHOLD = 90;   // 駒1つ分ほどの下がり方から
const OPT = { depth: 6, exact: true, nodeLimit: 60000 };

export function unsupported() {
    return null;
}

export function turningInfo(from, next) {
    const last = next.lastMove;
    if (!last?.path) return null;
    return { board: [...from.board], side: sideOfSeat(from.current, from.firstSeat ?? 0), seat: from.current, path: [...last.path], captured: [...(last.captured ?? [])] };
}

const same = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

export function judgeAt({ board, side, seat, path, captured }) {
    const { scored } = analyze(board, side, OPT);
    // 取る手がいくつもあるときは、行き先と取った駒で見分ける
    const played = scored.find(m => m.from === path[0] && m.to === path.at(-1) && same(m.over, captured));
    if (!played) return null;
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    const name = (m) => `${coordName(m.from)}→${coordName(m.to)}${m.over.length ? `（${m.over.length}個取り）` : ''}`;
    return { seat, side, played: name(played), best: name(best), from: best.from, to: best.to, over: best.over, bestScore: best.score, score: played.score };
}

export function describe(mark) {
    return { who: SIDE_NAME[mark.side], played: mark.played, best: mark.best };
}
