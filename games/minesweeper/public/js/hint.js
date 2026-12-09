/**
 * ヒント（確実に決まるマス）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:  'first'（まだ1つも開けていない）| 'wrongFlag'（旗を立てたマスが、確実に安全）
 *          | 'safe'（確実に安全なマス）| 'mine'（確実に地雷のマス）| 'luck'（確実に決まるマスがない）| 'none'（遊びが終わっている）,
 *   cell:  マスの番号（safe・mine・wrongFlag のとき。なければ null）,
 *   from:  根拠になった数字のマス（分からなければ null）,
 *   rule:  使った手（solver.js の rule）
 * }
 * 旗や印は見ない。見えている数字だけから決める
 */

import { deduce, viewOf } from './solver.js';
import { MARK_FLAG, cellRow, cellCol } from './game.js';

export const HINT_MAX_NODES = 20000;

const RULE_ORDER = { basic: 0, subset: 1, enum: 2, count: 3 };
const byRule = ([a, x], [b, y]) => (RULE_ORDER[x.rule] - RULE_ORDER[y.rule]) || (a - b);

export function suggest(game, { maxNodes = HINT_MAX_NODES } = {}) {
    if (game.status === 'won' || game.status === 'lost') return { kind: 'none', cell: null, from: null, rule: null };
    if (game.status === 'ready') return { kind: 'first', cell: null, from: null, rule: null };
    const { safe, mines } = deduce(viewOf(game), { maxNodes });
    const pick = (kind, entries) => {
        const [cell, reason] = entries.sort(byRule)[0];
        return { kind, cell, from: reason.from >= 0 ? reason.from : null, rule: reason.rule };
    };
    const wrong = [...safe].filter(([i]) => game.marks[i] === MARK_FLAG);
    if (wrong.length) return pick('wrongFlag', wrong);
    const open = [...safe];
    if (open.length) return pick('safe', open);
    const unflagged = [...mines].filter(([i]) => game.marks[i] !== MARK_FLAG);
    if (unflagged.length) return pick('mine', unflagged);
    return { kind: 'luck', cell: null, from: null, rule: null };
}

// マスの呼び名（'3行目の5列目'）
export const cellName = (game, i) => `${cellRow(game, i) + 1}行${cellCol(game, i) + 1}列`;

// ヒントを短い文にする
export function hintText(game, hint) {
    const name = hint.cell === null ? '' : cellName(game, hint.cell);
    const why = hint.from === null ? '' : `（${cellName(game, hint.from)}の ${game.numbers[hint.from]} から）`;
    switch (hint.kind) {
        case 'first': return '最初のマスを開けてみましょう。最初の1手は、地雷を踏みません';
        case 'safe': return `${name}は、地雷ではありません${why}`;
        case 'mine': return `${name}は、地雷です${why}`;
        case 'wrongFlag': return `${name}の旗はまちがいです。そこは地雷ではありません${why}`;
        case 'luck': return '運に頼る場面です。確実に決まるマスはありません';
        default: return '';
    }
}

// 操作を短い文にする（履歴用。game は、操作を打つ前の局面）
export function commandText(game, command) {
    const name = cellName(game, command.i);
    if (command.type === 'open') return `${name}を開く`;
    if (command.type === 'chord') return `${name}のまわりを開く`;
    return [`${name}の印を外す`, `${name}に旗を立てる`, `${name}にはてなを付ける`][command.mark];
}
