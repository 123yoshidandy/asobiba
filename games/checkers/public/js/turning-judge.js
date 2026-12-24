/**
 * 分かれ目の調べ方（DOM に依存しない）。CPU と同じ読みで、決まった数の局面まで読んで点にする
 * 局面：見返しのビュー（盤・手番・手数）
 */

import { analyze } from './engine.js';
import { applyMove, colorOf, pathName, sizeOf } from './rules.js';

export const THRESHOLD = 70;
const OPT = { depth: 3, maxDepth: 8, nodeLimit: 15000, margin: Infinity };
const COLOR = { 1: '赤', 2: '白' };

export function judge(position, next) {
    const color = colorOf(position.current, position.redSeat ?? 0);
    const { moves, scored } = analyze(position.board, color, { ...OPT, misere: Boolean(position.misere), flying: Boolean(position.flying) });
    const after = next.board.join();
    // 指した手は、指したあとの盤が同じになる手
    const found = scored.find(s => applyMove(position.board, moves[s.index]).join() === after);
    if (!found) return null;
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    return { seat: position.current, played: moves[found.index], best: moves[best.index], bestScore: best.score, score: found.score };
}

export function describe(mark, position) {
    const color = COLOR[colorOf(mark.seat, position.redSeat ?? 0)];
    const name = position.players[mark.seat]?.name ?? '';
    const size = sizeOf(position.board);
    const text = (move) => pathName(move.path, move.caps, size);
    return { who: !name || name === color ? color : `${color}（${name}）`, played: text(mark.played), best: text(mark.best) };
}
