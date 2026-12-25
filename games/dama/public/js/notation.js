/**
 * 終局のあとにコピーする棋譜（PDN。GameType 30＝トルコ式ドラフツ）。画面と保存に触れない
 * マスは座標（a1 は先手の左下）。取らない手は「-」、取る手は「x」で、連続して取る手は着いたマスを全部書く
 * GameType 30 は White が先手なので、画面の黒（先手）を White と書く
 */

import { coordName } from './rules.js';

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

export const squareText = (sq) => coordName(sq).toLowerCase();

export const canExport = (view) => Boolean(view?.over && view.record?.length);

// level は CPU の強さの id（分からなければ省く）。出せない対局は null
export function pdnText(view, { level = null } = {}) {
    if (!canExport(view)) return null;
    const first = view.firstSeat;
    const result = view.winner === null ? '1/2-1/2' : view.winner === first ? '1-0' : '0-1';
    const tags = [
        ['Event', '?'], ['Site', '?'], ['Date', '????.??.??'], ['Round', '?'],
        ['White', nameOf(view.players[first], level)], ['Black', nameOf(view.players[1 - first], level)],
        ['Result', result], ['GameType', '30,W,8,8,A0,0']
    ];
    const moves = view.record.map(({ path, capture }) => path.map(squareText).join(capture ? 'x' : '-'));
    return text(tags, moves, result);
}
