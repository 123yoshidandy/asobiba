/**
 * 分かれ目の調べ方（DOM に依存しない）。CPU と同じ読みで、決まった数の局面まで読んで点にする
 * 局面：reviewMoves・reviewView で戻した盤に、次に打つ側（seat）と色（color）を足したもの
 */

import { analyze, WIN } from './engine.js';
import { colorOf, legalMoves, countStones, sqName } from './rules.js';
import { reviewMoves, reviewView } from './review.js';

export const THRESHOLD = 60;
const OPT = { depth: 3, maxDepth: 8, nodeLimit: 8000, exact: 9, exactLimit: 150000, margin: Infinity };
const COLOR = { 1: '黒', 2: '白' };

export function turningNote(view) {
    if (view.three) return '3人で打つ対局では、分かれ目は調べません（読みが2人用のためです）';
    if (view.numbers) return '番号の石では、分かれ目は調べません（点の数え方が違うためです）';
    if (view.special || view.shields) return '特別な手がある対局では、分かれ目は調べません（読みが札を扱えないためです）';
    return null;
}

export function turningSteps(view) {
    const moves = reviewMoves(view) ?? [];
    return Array.from({ length: moves.length + 1 }, (_, i) => {
        const shown = reviewView(view, i);
        const seat = moves[i]?.seat ?? null;
        return { board: shown.board, lastMove: shown.lastMove, ply: i, seat, color: seat === null ? null : colorOf(seat, view.blackSeat ?? 0), misere: view.misere, ...(view.gravity ? { gravity: true } : {}), size: view.size ?? 8, players: view.players };
    });
}

const bestOf = (scored) => scored.reduce((a, b) => (b.score > a.score ? b : a));

// 読み切りの終盤は、指した手の点が上限だけのことがあるので、指したあとの盤を読み直す
function playedExact(position, next, opt) {
    const { color } = position;
    for (const [side, sign] of [[3 - color, -1], [color, 1]]) {
        if (legalMoves(next.board, side, opt.gravity).length) return sign * bestOf(analyze(next.board, side, opt).scored).score;
    }
    const counts = countStones(next.board);
    let diff = color === 1 ? counts.black - counts.white : counts.white - counts.black;
    if (position.misere) diff = -diff;
    return diff > 0 ? WIN + diff : diff < 0 ? -WIN + diff : 0;
}

export function judge(position, next) {
    const opt = { ...OPT, misere: Boolean(position.misere), gravity: Boolean(position.gravity) };
    const { scored, exact } = analyze(position.board, position.color, opt);
    const played = next.lastMove.sq;
    const found = scored.find(s => s.sq === played);
    if (!found) return null;
    const best = bestOf(scored);
    let score = found.score;
    if (exact && score < best.score) score = playedExact(position, next, opt);
    return { seat: position.seat, played, best: best.sq, bestScore: best.score, score };
}

export function describe(mark, position) {
    const color = COLOR[position.color];
    const name = position.players[mark.seat]?.name ?? '';
    return { who: !name || name === color ? color : `${color}（${name}）`, played: sqName(mark.played, position.size), best: sqName(mark.best, position.size) };
}
