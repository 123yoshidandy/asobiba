/**
 * 終局のあとにコピーする棋譜（PDN。GameType 21＝イングリッシュ・ドラフツ）。画面と保存に触れない
 * マス番号は 1〜32。先手（画面の赤。PDN の Black）の側が 1〜12。取らない手は「-」、取る手は「x」で、連続して取る手は着いたマスを全部書く
 * 結果の 1-0 は White（後手）の勝ち
 */

import { colorOfPiece, isKing, RED } from './rules.js';

const LINE_WIDTH = 79;

const wrap = (tokens) => {
    const lines = [''];
    for (const token of tokens) {
        const last = lines.at(-1);
        if (last && last.length + 1 + token.length > LINE_WIDTH) lines.push(token);
        else lines[lines.length - 1] = last ? `${last} ${token}` : token;
    }
    return lines.join('\n');
};

// 2手ごとに番号を付ける（先手の手の前）
const numbered = (moves) => moves.flatMap((move, i) => (i % 2 === 0 ? [`${i / 2 + 1}.`, move] : [move]));

const nameOf = (player, level) => {
    if (!player.isCPU) return 'Player';
    const strength = player.cpuLevel ?? level;
    return strength ? `CPU (${strength})` : 'CPU';
};

const text = (tags, moves, result) => `${tags.map(([key, value]) => `[${key} "${value}"]`).join('\n')}\n\n${wrap([...numbered(moves), result])}\n`;

// 盤を180度回して、左上から暗いマスを数えた番号
export const pdnSquare = (sq, size = 8) => Math.floor((size * size - 1 - sq) / 2) + 1;

// 標準の形で書けるのは、8×8 のふつうの決まりだけ（10×10・逆ルール・とんで来る王は出さない）
export const canExport = (view) => Boolean(view?.over && view.record?.length && view.size === 8 && !view.misere && !view.flying);

const fen = (board) => {
    const side = (red) => board.flatMap((p, sq) => (p && (colorOfPiece(p) === RED) === red ? [{ n: pdnSquare(sq), king: isKing(p) }] : []))
        .sort((a, b) => a.n - b.n).map(({ n, king }) => `${king ? 'K' : ''}${n}`).join(',');
    return `B:W${side(false)}:B${side(true)}`;
};

// level は CPU の強さの id（分からなければ省く）。出せない対局は null
export function pdnText(view, { level = null } = {}) {
    if (!canExport(view)) return null;
    const black = view.redSeat;
    const result = view.winner === null ? '1/2-1/2' : view.winner === black ? '0-1' : '1-0';
    const tags = [
        ['Event', '?'], ['Site', '?'], ['Date', '????.??.??'], ['Round', '?'],
        ['Black', nameOf(view.players[black], level)], ['White', nameOf(view.players[1 - black], level)],
        ['Result', result], ['GameType', '21']
    ];
    // ランダムな出だしは、始めの局面を書く
    if (view.start) tags.push(['SetUp', '1'], ['FEN', fen(view.start)]);
    const moves = view.record.map(({ path, capture }) => path.map((sq) => pdnSquare(sq)).join(capture ? 'x' : '-'));
    return text(tags, moves, result);
}
