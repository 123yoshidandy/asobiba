/**
 * 終局のあとにコピーする棋譜（PGN）。画面と保存に触れない
 * 指し手の文字（SAN）は、対局が作ったもの（view.sans。rules.js の toSan）をそのまま使う
 */

import { START_FEN } from './rules.js';

const LINE_WIDTH = 79;

// PGN で正しく書ける対局か：ふつうの勝ち方の8×8で、ふつうかチェス960（駒落ちは開始の局面を書く）。霧・持ち駒・変わった遊び方は出さない
export const canExport = (view) => Boolean(view?.over && view.result && view.sans.length
    && ['standard', 'chess960'].includes(view.variant) && view.goal === 'standard' && !view.fog && !view.drops);

const resultOf = ({ winner }) => (winner === null ? '1/2-1/2' : winner === 0 ? '1-0' : '0-1');

// view は色の順（0：白）。level は CPU の強さの id（分からなければ省く）。出せない対局は null
export function pgnText(view, { level = null } = {}) {
    if (!canExport(view)) return null;
    const name = (p) => {
        if (!p.isCPU) return 'Player';
        const strength = p.cpuLevel ?? level;
        return strength ? `CPU (${strength})` : 'CPU';
    };
    const result = resultOf(view.result);
    const tags = [
        ['Event', '?'], ['Site', '?'], ['Date', '????.??.??'], ['Round', '?'],
        ['White', name(view.players[0])], ['Black', name(view.players[1])], ['Result', result]
    ];
    if (view.variant === 'chess960') tags.push(['Variant', 'Chess960']);
    if (view.variant === 'chess960' || view.startFen !== START_FEN) tags.push(['SetUp', '1'], ['FEN', view.startFen]);

    const [, side, , , , full = '1'] = view.startFen.split(' ');
    const first = (Number(full) - 1) * 2 + (side === 'b' ? 1 : 0);
    const tokens = [];
    view.sans.forEach((san, i) => {
        const ply = first + i;
        const number = Math.floor(ply / 2) + 1;
        if (ply % 2 === 0) tokens.push(`${number}.`);
        else if (i === 0) tokens.push(`${number}...`);
        tokens.push(san);
    });
    tokens.push(result);

    const lines = [''];
    for (const token of tokens) {
        const last = lines.at(-1);
        if (last && last.length + 1 + token.length > LINE_WIDTH) lines.push(token);
        else lines[lines.length - 1] = last ? `${last} ${token}` : token;
    }
    return `${tags.map(([key, value]) => `[${key} "${value}"]`).join('\n')}\n\n${lines.join('\n')}\n`;
}
