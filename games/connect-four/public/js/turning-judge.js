/**
 * 分かれ目の調べ方（DOM に依存しない）。CPU と同じ読みで、決まった数の局面まで読んで点にする
 * 局面：reviewMoves・reviewView で戻した盤に、次に打つ側（seat）と色（color）を足したもの
 */

import { analyze } from './engine.js';
import { colorOf } from './rules.js';
import { reviewMoves, reviewView } from './review.js';

export const THRESHOLD = 15;
const OPT = { depth: 4, maxDepth: 10, nodeLimit: 25000, margin: Infinity };
const COLOR = { 1: '赤', 2: '黄' };

export function turningNote(view) {
    if (view.three) return '3人の遊び方では、分かれ目は調べません（2人の読みが使えないためです）';
    if (view.pop) return '下から抜ける遊び方では、分かれ目は調べません（抜く手を同じ読みで比べられないためです）';
    if (view.sides) return '四方から差し込む遊び方では、分かれ目は調べません（列の読みが使えないためです）';
    return null;
}

export function turningSteps(view) {
    const moves = reviewMoves(view) ?? [];
    return Array.from({ length: moves.length + 1 }, (_, i) => {
        const shown = reviewView(view, i);
        const seat = moves[i]?.seat ?? null;
        return { board: shown.board, lastMove: shown.lastMove, ply: i, seat, color: seat === null ? null : colorOf(seat, view.redSeat ?? 0), misere: view.misere, players: view.players };
    });
}

export function judge(position, next) {
    const { scored } = analyze(position.board, position.color, { ...OPT, misere: Boolean(position.misere) });
    const played = next.lastMove.col;
    const found = scored.find(s => s.col === played);
    if (!found) return null;
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    return { seat: position.seat, played, best: best.col, bestScore: best.score, score: found.score };
}

export function describe(mark, position) {
    const color = COLOR[position.color];
    const name = position.players[mark.seat]?.name ?? '';
    return { who: !name || name === color ? color : `${color}（${name}）`, played: `${mark.played + 1}列目`, best: `${mark.best + 1}列目` };
}
