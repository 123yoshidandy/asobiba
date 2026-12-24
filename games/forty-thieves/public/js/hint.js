/**
 * ヒント（おすすめの手）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:    'solver'（上がりまでの手順の最初の手）| 'guess'（手順は決まらないが、よさそうな手）| 'none'（進める手がない）,
 *   command: おすすめの操作（game.js の操作）か null
 * }
 * ソルバーは、山札の並びも見て手順を探す。見つかれば、おすすめの手を打っても、上がれる局面のまま進める
 * 見つけた手順は覚えておき、そのとおりに打っている間は続きを返す（毎回探し直すと、同じ札が行き来することがある）
 * 手順を外れたときは、対局で通った局面へ戻らない手順を選ぶ
 */

import { createGame, applyCommand, cloneGame, topCard, suitOf, rankOf } from './game.js';
import { solve, firstChoice, stateKey, isDeadEnd } from './solver.js';

export const HINT_MAX_NODES = 30000;

// 覚えた手順：局面そのもの → 次の操作。配置（シード）が変わったら忘れる
const plan = new Map();
let planSeed = null;

const positionOf = (game) => JSON.stringify([game.stock.length, game.waste, game.tableau, game.found]);

function remember(game, commands) {
    const sim = cloneGame(game);
    for (const command of commands) {
        plan.set(positionOf(sim), command);
        if (!applyCommand(sim, command).ok) return;
    }
}

// 今の局面と、それより前に通った局面の鍵（今の局面を含むのは、札を動かしても同じ局面になる手を除くため）
function pastKeys(game) {
    const keys = new Set([stateKey(game)]);
    try {
        const sim = createGame({ seed: game.seed, rule: game.rule });
        for (const command of game.commands) {
            keys.add(stateKey(sim));
            if (!applyCommand(sim, command).ok) break;
        }
    } catch {
        // 再現できない局面（組み立てた局面）は、通った局面なしとして扱う
    }
    return keys;
}

// 手順が、通った局面へ戻るか
function revisits(game, commands, past) {
    const sim = cloneGame(game);
    return commands.some(command => applyCommand(sim, command).ok && past.has(stateKey(sim)));
}

export function suggest(game, { maxNodes = HINT_MAX_NODES } = {}) {
    if (game.won) return { kind: 'none', command: null };
    const seedKey = `${game.seed}:${game.rule}`;
    if (seedKey !== planSeed) {
        plan.clear();
        planSeed = seedKey;
    }
    const known = plan.get(positionOf(game));
    if (known) return { kind: 'solver', command: { ...known } };
    if (isDeadEnd(game)) return { kind: 'none', command: null };

    const result = solve(game, { maxNodes });
    const past = pastKeys(game);
    if (result.status === 'solved') {
        let { commands } = result;
        // 通った局面へ戻る手順なら、残りの調べる数で、戻らない手順を探し直す（全体の上限は変えない）
        if (revisits(game, commands, past)) {
            const forward = solve(game, { maxNodes: maxNodes - result.nodes, avoid: past });
            if (forward.status === 'solved') commands = forward.commands;
        }
        remember(game, commands);
        return { kind: 'solver', command: commands[0] };
    }
    const command = firstChoice(game, { avoid: past });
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
