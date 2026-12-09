/**
 * ヒント（おすすめの手）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:    'solver'（上がりまでの手順の最初の手）| 'guess'（手順は決まらないが、よさそうな手）
 *            | 'dead'（ここからは上がれない）| 'none'（動かせる手がない）,
 *   command: おすすめの操作（game.js の操作）か null,
 *   undo:    'dead' のとき、何手戻せば上がれるか（分からなければ null）
 * }
 * ソルバーは、山札の並びも見て手順を探す。おすすめの手を打っても、上がれる局面のまま進める
 */

import { replay, cardAt, suitOf, rankOf } from './game.js';
import { solve, firstChoice } from './solver.js';

export const HINT_MAX_NODES = 100000;
const RESCUE_MAX_NODES = 30000;

export function suggest(game, { maxNodes = HINT_MAX_NODES, stateAt } = {}) {
    if (game.won) return { kind: 'none', command: null, undo: null };
    const result = solve(game, { maxNodes });
    if (result.status === 'solved') return { kind: 'solver', command: result.commands[0], undo: null };
    if (result.status === 'unsolvable') return { kind: 'dead', command: null, undo: undoCountToSolvable(game, { stateAt }) };
    const command = firstChoice(game);
    return command ? { kind: 'guess', command, undo: null } : { kind: 'none', command: null, undo: null };
}

/**
 * 何手戻せば上がれる局面になるか（見つからなければ null）
 * 上がれなくなった局面より前は上がれるので、戻す手数を二分して探す
 * stateAt(length)：最初の length 手を打った局面を返す関数（省くと、シードと操作の列から再現する）
 */
export function undoCountToSolvable(game, { maxNodes = RESCUE_MAX_NODES, stateAt } = {}) {
    const total = game.commands.length;
    const at = stateAt ?? ((length) => replay({ seed: game.seed, redeals: game.redeals, commands: game.commands.slice(0, length) }));
    const solvableAt = (length) => solve(at(length), { maxNodes }).status === 'solved';
    if (!total || !solvableAt(0)) return null;
    let low = 0; // 上がれると分かっている長さ
    let high = total; // 上がれない長さ
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (solvableAt(middle)) low = middle;
        else high = middle;
    }
    return total - low;
}

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${RANK_LABELS[rankOf(card)]}`;

// 操作を短い文にする（game は、操作を打つ前の局面）
export function commandText(game, command) {
    if (command.type === 'draw') return game.stock.length ? '山札をめくる' : 'めくった札を山札に戻す';
    const first = cardAt(game, command.a);
    const second = command.b ? cardAt(game, command.b) : null;
    if (first === null) return '札を取る';
    return second === null ? `${cardText(first)} を取る` : `${cardText(first)} と ${cardText(second)} を取る`;
}
