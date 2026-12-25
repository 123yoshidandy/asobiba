/**
 * 分かれ目の調べ方（DOM に依存しない）。CPU と同じ読みで、決まった深さまで読んで点にする
 * 局面：見返しのビュー（盤・手番・手数・直前の手）
 */

import { analyze } from './engine.js';
import { colorOf, coordName } from './rules.js';

export const THRESHOLD = 90;
const DEPTH = 3;
const COLOR = { 1: '橙', 2: '紫' };

export function judge(position, next) {
    const color = colorOf(position.current, position.orangeSeat ?? 0);
    const { scored } = analyze(position.board, position.size, color, { depth: DEPTH, knight: position.knight === true });
    const { from, to } = next.lastMove;
    const found = scored.find(s => s.from === from && s.to === to);
    if (!found) return null;
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    return { seat: position.current, played: { from, to }, best: { from: best.from, to: best.to }, bestScore: best.score, score: found.score };
}

export function describe(mark, position) {
    const color = COLOR[colorOf(mark.seat, position.orangeSeat ?? 0)];
    const name = position.players[mark.seat]?.name ?? '';
    const text = ({ from, to }) => `${coordName(from, position.size)}→${coordName(to, position.size)}`;
    return { who: !name || name === color ? color : `${color}（${name}）`, played: text(mark.played), best: text(mark.best) };
}
