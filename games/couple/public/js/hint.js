/**
 * ヒント（おすすめの手）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:    'solver'（取りきるまでの手順の最初の手）| 'guess'（手順は決まらないが、よさそうな手）
 *            | 'dead'（ここからは取りきれない）| 'none'（動かせる手がない）,
 *   command: おすすめの操作（game.js の操作）か null,
 *   undo:    'dead' のとき、何手戻せば取りきれるか（分からなければ null）
 * }
 * ソルバーは、山札の並びも見て手順を探す。おすすめの手を打っても、取りきれる局面のまま進める
 * ヒントはソルバーの結果だけで決まる（CPU の強さの設定はない）
 */

import { replay, currentCard, suitOf, rankOf, isFree, cloneGame, applyCommand, emptyCells, CELLS, COLS } from './game.js';
import { solve, firstChoice } from './solver.js';

export const HINT_MAX_NODES = 150000;
const RESCUE_MAX_NODES = 40000;

export function suggest(game, { maxNodes = HINT_MAX_NODES, stateAt } = {}) {
    if (game.won) return { kind: 'none', command: null, undo: null };
    const result = solve(game, { maxNodes });
    if (result.status === 'solved') return { kind: 'solver', command: result.commands[0], undo: null };
    if (result.status === 'unsolvable') return { kind: 'dead', command: null, undo: undoCountToSolvable(game, { stateAt }) };
    const command = firstChoice(game);
    return command ? { kind: 'guess', command, undo: null } : { kind: 'none', command: null, undo: null };
}

/**
 * 何手戻せば取りきれる局面になるか（見つからなければ null）
 * 取りきれなくなった局面より前は取りきれるので、戻す手数を二分して探す
 * stateAt(length)：最初の length 手を打った局面を返す関数（省くと、シードと操作の列から再現する）
 */
export function undoCountToSolvable(game, { maxNodes = RESCUE_MAX_NODES, stateAt } = {}) {
    const total = game.commands.length;
    const at = stateAt ?? ((length) => replay({ seed: game.seed, commands: game.commands.slice(0, length) }));
    const solvableAt = (length) => solve(at(length), { maxNodes }).status === 'solved';
    if (!total || !solvableAt(0)) return null;
    let low = 0; // 取りきれると分かっている長さ
    let high = total; // 取りきれない長さ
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
const cellText = (cell) => `${Math.floor(cell / COLS) + 1}段${(cell % COLS) + 1}列`;

export function commandText(game, command) {
    if (command.type === 'pair') return `${cardText(game.field[command.a])}（${cellText(command.a)}）と ${cardText(game.field[command.b])}（${cellText(command.b)}）を取る`;
    const current = currentCard(game);
    const name = current === undefined ? '今の札' : cardText(current);
    if (command.type === 'take') return `今の札 ${name} で、${cardText(game.field[command.cell])}（${cellText(command.cell)}）を取る`;
    return `今の札 ${name} を、${cellText(command.cell)}の空きに置く`;
}

// 取れる札（空きに接している札）のセル
const freeCells = (game) => Array.from({ length: CELLS }, (_, cell) => cell).filter(cell => isFree(game, cell));

// command を打つと、取れるようになる札の数と、取れなくなる札の数
function effect(game, command) {
    const after = cloneGame(game);
    applyCommand(after, command);
    const before = new Set(freeCells(game));
    // 置いた札そのものは数えない（置く前は、札がないマス）
    const opened = freeCells(after).filter(cell => game.field[cell] !== null && !before.has(cell)).length;
    const blocked = [...before].filter(cell => after.field[cell] !== null && !isFree(after, cell)).length;
    return { opened, blocked };
}

// おすすめの手の理由の一言（なければ ''）。game は、操作を打つ前の局面
export function reasonText(game, command) {
    const { opened, blocked } = effect(game, command);
    if (command.type !== 'place') return opened ? `新しく${opened}枚が取れるようになります` : '';
    if (!blocked) return 'となりの札をふさがない空きです';
    const fewest = Math.min(...emptyCells(game).map(cell => effect(game, { type: 'place', cell }).blocked));
    return blocked === fewest ? `ふさぐのは${blocked}枚で、一番少ない空きです` : `${blocked}枚をふさぎますが、あとで取れます`;
}
