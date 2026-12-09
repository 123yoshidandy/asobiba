/**
 * ヒント（おすすめの手）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:    'solver'（上がりまでの手順の最初の手）| 'guess'（手順は決まらないが、よさそうな手）| 'none'（動かせる手がない）,
 *   command: おすすめの操作（game.js の操作）か null
 * }
 * ソルバーは、伏せた札と山札の並びも見て手順を探す。見つかれば、おすすめの手を打っても、上がれる局面のまま進める
 * 見つからなければ（マーク4種類はほとんどこちら）、ソルバーが最初に調べる手をすすめる
 */

import { cardsAt, suitOf, rankOf } from './game.js';
import { solve, firstChoice } from './solver.js';

export const HINT_MAX_NODES = 30000;

export function suggest(game, { maxNodes = HINT_MAX_NODES } = {}) {
    if (game.won) return { kind: 'none', command: null };
    const result = solve(game, { maxNodes });
    if (result.status === 'solved') return { kind: 'solver', command: result.commands[0] };
    const command = firstChoice(game);
    return command ? { kind: 'guess', command } : { kind: 'none', command: null };
}

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardText = (card, suits) => `${SUIT_MARKS[suitOf(card, suits)]}${RANK_LABELS[rankOf(card)]}`;

// 操作を短い文にする（game は、操作を打つ前の局面）
export function commandText(game, command) {
    if (command.type === 'deal') return '山札から10枚を配る';
    const cards = cardsAt(game, command.from, command.count ?? 1);
    const name = cards ? cardText(cards[0], game.suits) : '札';
    const many = cards && cards.length > 1 ? `から${cards.length}枚` : '';
    const target = game.tableau[command.to].up;
    return target.length ? `${name}${many} を ${cardText(target[target.length - 1], game.suits)} の上へ` : `${name}${many} を空いた列へ`;
}
