/**
 * ヒント（おすすめの手）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:    'solver'（上がりまでの手順の最初の手）| 'guess'（手順は決まらないが、よさそうな手）| 'none'（進める手がない）,
 *   command: おすすめの操作（game.js の操作）か null
 * }
 * ソルバーは、伏せた札と山札の並びも見て手順を探す。見つかれば、おすすめの手を打っても、上がれる局面のまま進める
 * 見つけた手順は覚えておき、そのとおりに打っている間は続きを返す（毎回探し直すと、同じ札が行き来することがある）
 * 見つからなければ（マーク4種類はほとんどこちら）、ソルバーが最初に調べる手をすすめる
 * どちらも、対局で通った局面へ戻る手は避ける
 */

import { createGame, applyCommand, cloneGame, replay, cardsAt, suitOf, rankOf } from './game.js';
import { solve, firstChoice, stateKey, DAILY_MAX_NODES } from './solver.js';

export const HINT_MAX_NODES = 30000;

// 覚えた手順：局面の鍵 → 次の操作。配牌（シード・マークの種類の数）が変わったら忘れる
const plan = new Map();
let planDeal = '';
let lost = false; // この配牌は、始めの局面からも手順が見つからない

function usePlanOf(game) {
    const deal = `${game.seed}/${game.suits}/${game.small === true}/${game.scorpion === true}`;
    if (deal === planDeal) return;
    plan.clear();
    planDeal = deal;
    lost = false;
}

function remember(game, commands) {
    const sim = cloneGame(game);
    for (const command of commands) {
        plan.set(stateKey(sim), command);
        if (!applyCommand(sim, command).ok) return;
    }
}

// 対局で通った局面の鍵（始めから順。今の局面は含めない）
function history(game) {
    const keys = [];
    const sim = createGame({ seed: game.seed, suits: game.suits, small: game.small, scorpion: game.scorpion });
    for (const command of game.commands) {
        keys.push(stateKey(sim));
        if (!applyCommand(sim, command).ok) break; // 組み立てた局面（テスト）は、再現できる所まで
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
    usePlanOf(game);
    const known = plan.get(stateKey(game));
    if (known) return { kind: 'solver', command: { ...known } };

    // まだ1手も打っていなければ、配牌を選んだときと同じ数まで調べる（上がれると確かめた配牌で、手順が見つからないことがないように）
    const nodes = !game.commands.length && game.suits < 4 ? Math.max(maxNodes, DAILY_MAX_NODES) : maxNodes;
    const result = solve(game, { maxNodes: nodes });
    const past = new Set(history(game));
    if (result.status === 'solved') {
        let { commands } = result;
        if (revisits(game, commands, past)) {
            const forward = solve(game, { maxNodes, avoid: past });
            if (forward.status === 'solved') commands = forward.commands;
        }
        remember(game, commands);
        return { kind: 'solver', command: { ...commands[0] } };
    }
    const command = firstChoice(game, { avoid: past });
    return command ? { kind: 'guess', command } : { kind: 'none', command: null };
}

/**
 * 手順が見つからない局面から、何手戻せば上がれる手順が見つかるか（始めの局面でも見つからなければ null）
 * 1回の探索に時間がかかるので、探すたびに yield して、画面に描く間を返す
 * 見つけた手順は覚えるので、戻したあとのヒントは、その手順をすすめる
 */
export function* rescueSteps(game, { maxNodes = HINT_MAX_NODES } = {}) {
    usePlanOf(game);
    const total = game.commands.length;
    if (!total) return null;
    const at = (n) => replay({ seed: game.seed, suits: game.suits, small: game.small, scorpion: game.scorpion, commands: game.commands.slice(0, n) });
    const solvable = (n, nodes = maxNodes) => {
        const before = at(n);
        const result = solve(before, { maxNodes: nodes });
        if (result.status === 'solved') remember(before, result.commands);
        return result.status === 'solved';
    };
    // 覚えた手順の上にあった、いちばん新しい局面からは、探さなくても上がれる
    const keys = history(game);
    let low = keys.findLastIndex(key => plan.has(key));
    if (low < 0) {
        // 始めの局面は、配牌を選んだときと同じ数まで調べる
        if (lost || !solvable(0, Math.max(maxNodes, DAILY_MAX_NODES))) {
            lost = true;
            return null;
        }
        low = 0;
    }
    let high = total; // ここからは、手順が見つからない
    while (high - low > 1) {
        yield;
        const middle = (low + high) >> 1;
        if (solvable(middle)) low = middle;
        else high = middle;
    }
    return total - low;
}

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardText = (card, suits) => `${SUIT_MARKS[suitOf(card, suits)]}${RANK_LABELS[rankOf(card)]}`;

// 操作を短い文にする（game は、操作を打つ前の局面）
export function commandText(game, command) {
    if (command.type === 'deal') return `山札から${game.stock.length ? Math.min(game.tableau.length, game.stock.length) : game.tableau.length}枚を配る`;
    const cards = cardsAt(game, command.from, command.count ?? 1);
    const name = cards ? cardText(cards[0], game.suits) : '札';
    const many = cards && cards.length > 1 ? `から${cards.length}枚` : '';
    const target = game.tableau[command.to].up;
    return target.length ? `${name}${many} を ${cardText(target[target.length - 1], game.suits)} の上へ` : `${name}${many} を空いた列へ`;
}
