/**
 * ヒント（おすすめの手）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:    'solver'（上がりまでの手順の最初の手）| 'guess'（手順は決まらないが、よさそうな手）| 'none'（動かせる手がない）,
 *   command: おすすめの操作（game.js の操作）か null
 * }
 * ソルバーは、山札の並びも見て手順を探す。見つかれば、おすすめの手を打っても、上がれる局面のまま進める
 * 見つからなければ、ソルバーが最初に調べる手をすすめる
 */

import { topCard, suitOf, rankOf } from './game.js';
import { solve, firstChoice } from './solver.js';

export const HINT_MAX_NODES = 30000;

// 前に見つけた手順（最初からの操作の列）。手順どおりに進んでいる間は、探し直さずに続きを返す
// （探し直すと、別の手順になって、ヒントどおりに打っても同じところを回ってしまうことがある）
let plan = null;

const sameCommand = (a, b) => a.type === b.type && a.from === b.from && a.to === b.to;
const followsPlan = (game) => plan && plan.seed === game.seed && game.commands.length < plan.commands.length
    && game.commands.every((command, i) => sameCommand(command, plan.commands[i]));

export function suggest(game, { maxNodes = HINT_MAX_NODES } = {}) {
    if (game.won) return { kind: 'none', command: null };
    if (followsPlan(game)) return { kind: 'solver', command: plan.commands[game.commands.length] };
    const result = solve(game, { maxNodes });
    if (result.status === 'solved') {
        plan = { seed: game.seed, commands: [...game.commands, ...result.commands] };
        return { kind: 'solver', command: result.commands[0] };
    }
    const command = firstChoice(game);
    return command ? { kind: 'guess', command } : { kind: 'none', command: null };
}

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${RANK_LABELS[rankOf(card)]}`;

// 操作を短い文にする（game は、操作を打つ前の局面）
export function commandText(game, command) {
    if (command.type === 'draw') return '山札を1枚めくる';
    const card = topCard(game, command.from);
    const name = card === undefined ? '札' : cardText(card);
    if (command.type === 'found') return `${name} を組札へ`;
    const target = game.tableau[command.to];
    return target.length ? `${name} を ${cardText(target[target.length - 1])} の上へ` : `${name} を空いた列へ`;
}
