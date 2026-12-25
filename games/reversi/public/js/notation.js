/**
 * 終局のあとにコピーする棋譜（置いたマスの並び。「f5d6c3…」の形。列は左から a〜、行は上から 1〜。パスは書かない）。画面と保存に触れない
 */

import { sqName, initialBoard, colorOf, BLACK, WHITE } from './rules.js';
import { reviewMoves, reviewView } from './review.js';

const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// マスの並びだけで対局を表せるのは、ふつうの最初の配置から打った対局だけ
// （重力・六角・穴あき・四隅なし・配置ランダムは最初の盤が違う。番号の石・特別な手・3人は出さない）
export function canExport(view) {
    if (!view?.over || view.three || view.numbers || view.special || view.gravity || view.hex || !reviewMoves(view)) return false;
    const start = reviewView(view, 0).board;
    return initialBoard(view.size).every((stone, sq) => start[sq] === stone);
}

// level は CPU の強さの id（分からなければ省く）。出せない対局は null
export function recordText(view, { level = null } = {}) {
    if (!canExport(view)) return null;
    const sideOfColor = (color) => (colorOf(0, view.blackSeat ?? 0) === color ? 0 : 1);
    const player = (color) => {
        if (view.players[sideOfColor(color)].isCPU) return `CPU${LEVEL_NAMES[level] ? `（${LEVEL_NAMES[level]}）` : ''}`;
        return view.coop && sideOfColor(color) === 0 ? 'ふたり（協力）' : 'プレイヤー';
    };
    const winner = view.winner === null ? '引き分け' : `${colorOf(view.winner, view.blackSeat ?? 0) === BLACK ? '黒' : '白'}の勝ち`;
    return [
        `リバーシ ${view.size}×${view.size}${view.misere ? '（少ない方が勝ち）' : ''}`,
        `黒：${player(BLACK)}`,
        `白：${player(WHITE)}`,
        `結果：黒${view.counts.black} 白${view.counts.white} ${winner}`,
        '',
        reviewMoves(view).map(m => sqName(m.sq, view.size)).join(''),
        ''
    ].join('\n');
}
