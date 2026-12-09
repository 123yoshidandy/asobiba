/**
 * ヒント（suggest）と、操作の説明の文。DOM に触れない
 */

import { rowColOf, neighborsOf, isEdgePiece, trayPieces } from './game.js';

/**
 * 次にはめるピースをすすめる。返り値：{ kind, piece, joins }（上がっていれば kind: 'none'）
 *   はまっているピースの隣になるものを優先する（隣が多いほど先）。まだ何もなければ、角から。
 *   同じ点なら、縁のピース、そのあとはトレイで先に出てくる順
 */
export function suggest(game) {
    if (game.won) return { kind: 'none', piece: null, joins: 0 };
    let best = null;
    for (const piece of trayPieces(game)) {
        const joins = neighborsOf(game, piece).filter(p => game.placed[p]).length;
        const { r, c } = rowColOf(game, piece);
        const corner = (r === 0 || r === game.rows - 1) && (c === 0 || c === game.cols - 1);
        const score = joins * 10 + (isEdgePiece(game, piece) ? 3 : 0) + (corner ? 2 : 0);
        if (!best || score > best.score) best = { piece, joins, score };
    }
    return { kind: best.joins ? 'join' : 'start', piece: best.piece, joins: best.joins };
}

// 1つの操作を説明する文（game はその操作を打つ前の局面）
export function commandText(game, command) {
    const { r, c } = rowColOf(game, command.piece);
    const joined = neighborsOf(game, command.piece).filter(p => game.placed[p]).length;
    return `${r + 1}行${c + 1}列をはめた${joined ? `（${joined}つとつながる）` : ''}`;
}
