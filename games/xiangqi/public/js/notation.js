/**
 * 終局のあとにコピーする棋譜（ICCS の座標の書き方。例：H2-E2）。画面と保存に触れない
 * 列は赤から見て左から A〜I、段は赤の手前が 0。見出しは PGN の形で、結果の 1-0 は赤の勝ち
 */

import { colOf, rowOf, ROWS } from './rules.js';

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

export const iccsSquare = (sq) => `${'ABCDEFGHI'[colOf(sq)]}${ROWS - 1 - rowOf(sq)}`;

// 伏せ駒（揭棋）は、この書き方では表せないので出さない
export const canExport = (view) => Boolean(view?.over && view.record?.length && !view.hidden);

// level は CPU の強さの id（分からなければ省く）。出せない対局は null
export function recordText(view, { level = null } = {}) {
    if (!canExport(view)) return null;
    const red = view.redSeat;
    const result = view.winner === null ? '1/2-1/2' : view.winner === red ? '1-0' : '0-1';
    const tags = [
        ['Game', 'Chinese Chess'], ['Event', '?'], ['Site', '?'], ['Date', '????.??.??'], ['Round', '?'],
        ['Red', nameOf(view.players[red], level)], ['Black', nameOf(view.players[1 - red], level)],
        ['Result', result], ['Format', 'ICCS']
    ];
    const moves = view.record.map(({ from, to }) => `${iccsSquare(from)}-${iccsSquare(to)}`);
    return text(tags, moves, result);
}
