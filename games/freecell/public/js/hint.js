/**
 * ヒント（おすすめの手）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:    'solver'（上がりまでの手順の最初の手）| 'guess'（手順は決まらないが、よさそうな手）
 *            | 'dead'（ここからは上がれない）| 'none'（動かせる手がない）,
 *   command: おすすめの操作（game.js の操作）か null,
 *   undo:    'dead' のとき、何手戻せば上がれるか（分からなければ null）
 * }
 * おすすめの手を打っても、上がれる局面のまま進める
 * 見つけた手順は覚えておき、そのとおりに打っている間は続きを返す（毎回探し直すと、同じ札が行き来することがある）
 * 手順を外れたときは、対局で通った局面へ戻らない手を先に選ぶ
 */

import { createGame, applyCommand, cloneState, replay, cardsAt, suitOf, rankOf, placeIndex, COL0 } from './game.js';
import { solve, firstChoice, stateKey } from './solver.js';

export const HINT_MAX_NODES = 30000;
const RESCUE_MAX_NODES = 8000;

// 覚えた手順：局面そのもの → 次の操作。問題の番号が変わったら忘れる
const plan = new Map();
let planNumber = null;

const positionOf = (game) => JSON.stringify([game.cells, game.found, game.cols]);
const copyOf = (game) => ({ ...cloneState(game), number: game.number, commands: [], won: false });
// 同じ番号でも、遊び方が違えば別の問題
const variantOf = (game) => ({ number: game.number, sameSuit: game.sameSuit === true, cells: game.cells.length, ...(game.eightOff && { eightOff: true }) });

function remember(game, commands) {
    const sim = copyOf(game);
    for (const command of commands) {
        plan.set(positionOf(sim), command);
        if (!applyCommand(sim, command).ok) return;
    }
}

// 今の局面より前に通った局面の鍵
function pastKeys(game) {
    const keys = new Set();
    try {
        const sim = createGame(variantOf(game));
        for (const command of game.commands) {
            keys.add(stateKey(sim));
            if (!applyCommand(sim, command).ok) break;
        }
    } catch {
        // 再現できない局面（組み立てた局面）は、通った局面なしとして扱う
    }
    keys.delete(stateKey(game));
    return keys;
}

// 手順が、通った局面へ戻るか
function revisits(game, commands, past) {
    const sim = copyOf(game);
    return commands.some(command => applyCommand(sim, command).ok && past.has(stateKey(sim)));
}

export function suggest(game, { maxNodes = HINT_MAX_NODES, deadline = Infinity } = {}) {
    if (game.won) return { kind: 'none', command: null, undo: null };
    const problem = JSON.stringify(variantOf(game));
    if (problem !== planNumber) {
        plan.clear();
        planNumber = problem;
    }
    const known = plan.get(positionOf(game));
    if (known) return { kind: 'solver', command: { ...known }, undo: null };

    const result = solve(game, { maxNodes, deadline });
    if (result.status === 'unsolvable') return { kind: 'dead', command: null, undo: undoCountToSolvable(game) };
    const past = pastKeys(game);
    if (result.status === 'solved') {
        let { commands } = result;
        if (revisits(game, commands, past)) {
            const forward = solve(game, { maxNodes, deadline, avoid: past });
            if (forward.status === 'solved') commands = forward.commands;
        }
        remember(game, commands);
        return { kind: 'solver', command: commands[0], undo: null };
    }
    const command = firstChoice(game, { avoid: past });
    return command ? { kind: 'guess', command, undo: null } : { kind: 'none', command: null, undo: null };
}

/**
 * 何手戻せば上がれる局面になるか（見つからなければ null）
 * 上がれなくなった局面より前は上がれるので、戻す手数を二分して探す
 */
export function undoCountToSolvable(game, { maxNodes = RESCUE_MAX_NODES } = {}) {
    const total = game.commands.length;
    const solvableAt = (length) => solve(replay({ ...variantOf(game), commands: game.commands.slice(0, length) }), { maxNodes }).status === 'solved';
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
    const cards = cardsAt(game, command.from, command.count ?? 1);
    const name = cards ? cardText(cards[0]) : '札';
    const many = cards && cards.length > 1 ? `から${cards.length}枚` : '';
    if (command.to[0] === 'f') return `${name} を組札へ`;
    if (command.to[0] === 'c') return `${name} をフリーセルへ`;
    const target = game.cols[placeIndex(command.to) - COL0];
    return target.length ? `${name}${many} を ${cardText(target[target.length - 1])} の上へ` : `${name}${many} を空いた列へ`;
}
