/**
 * ヒント（おすすめの手）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:    'solver'（上がりまでの手順の最初の手）| 'guess'（手順は決まらないが、よさそうな手）
 *            | 'dead'（ここからは上がれない）| 'none'（動かせる手がない）,
 *   command: おすすめの操作（game.js の操作）か null,
 *   undo:    'dead' のとき、何手戻せば上がれるか（分からなければ null）
 * }
 * ソルバーは、伏せた札と山札の並びも見て手順を探す。おすすめの手を打っても、上がれる局面のまま進める
 * 見つけた手順は覚えておき、そのとおりに打っている間は続きを返す（毎回探し直すと、同じ札が行き来することがある）
 * 手順を外れたときは、対局で通った局面へ戻らない手順を先に選ぶ
 */

import { createGame, applyCommand, cloneGame, replay, cardsAt, suitOf, rankOf, stacksOn, PILES, KING } from './game.js';
import { solve, firstChoice, stateKey, reachableCards, SELECT_MAX_NODES } from './solver.js';

export const HINT_MAX_NODES = 30000;
// 戻す手数を調べる上限。配置を選ぶときより小さいと、解ける配置の最初が「上がれる」と出ないことがある
const RESCUE_MAX_NODES = SELECT_MAX_NODES;

// 覚えた手順：局面そのもの → 次の操作。配置（シード・めくる枚数）が変わったら忘れる
const plan = new Map();
let planDeal = '';

const positionOf = (game) => JSON.stringify([game.stock, game.waste, game.foundations, game.tableau]);

function remember(game, commands) {
    const sim = cloneGame(game);
    for (const command of commands) {
        plan.set(positionOf(sim), command);
        if (!applyCommand(sim, command).ok) return;
    }
}

// 今の局面より前に通った局面の鍵。stateAt があれば、それで局面を作る
function pastKeys(game, stateAt) {
    const keys = new Set();
    try {
        const sim = stateAt ? null : createGame({ seed: game.seed, draw: game.draw });
        for (let n = 0; n < game.commands.length; n++) {
            keys.add(stateKey(stateAt ? stateAt(n) : sim));
            if (sim && !applyCommand(sim, game.commands[n]).ok) break;
        }
    } catch {
        // 再現できない局面（組み立てた局面）は、通った局面なしとして扱う
    }
    keys.delete(stateKey(game));
    return keys;
}

// 手順が、通った局面へ戻るか（めくるだけで鍵が変わらない間は見ない）
function revisits(game, commands, past) {
    const sim = cloneGame(game);
    let key = stateKey(sim);
    return commands.some(command => {
        applyCommand(sim, command);
        const next = stateKey(sim);
        const back = next !== key && past.has(next);
        key = next;
        return back;
    });
}

export function suggest(game, { maxNodes = HINT_MAX_NODES, stateAt } = {}) {
    if (game.won) return { kind: 'none', command: null, undo: null };
    const deal = `${game.seed}/${game.draw}`;
    if (deal !== planDeal) {
        plan.clear();
        planDeal = deal;
    }
    const known = plan.get(positionOf(game));
    if (known) return { kind: 'solver', command: { ...known }, undo: null };

    const result = solve(game, { maxNodes });
    if (result.status === 'unsolvable') return { kind: 'dead', command: null, undo: undoCountToSolvable(game, { stateAt }) };
    const past = pastKeys(game, stateAt);
    if (result.status === 'solved') {
        let { commands } = result;
        if (revisits(game, commands, past)) {
            const forward = solve(game, { maxNodes, avoid: past });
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
 * stateAt(length)：最初の length 手を打った局面を返す関数（省くと、シードと操作の列から再現する）
 */
export function undoCountToSolvable(game, { maxNodes = RESCUE_MAX_NODES, stateAt } = {}) {
    const total = game.commands.length;
    const at = stateAt ?? ((length) => replay({ seed: game.seed, draw: game.draw, commands: game.commands.slice(0, length) }));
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

/**
 * 進められる手がもうないか（山札を1周した人が知っている札だけで調べる。伏せた札の中身は使わない）
 * 進む手：組札に置く・山札の札を場に置く・伏せた札を表にする・列を空ける・組札に置ける札や別の札の置き場所を出す
 */
export function noProgressLeft(game) {
    if (game.won) return false;
    const toFoundation = card => game.foundations[suitOf(card)] === rankOf(card);
    const tops = game.tableau.map(pile => pile.up.at(-1));
    const fits = (card, top) => (top === undefined ? rankOf(card) === KING : stacksOn(card, top));
    const talon = reachableCards(game);
    if (talon.some(card => toFoundation(card) || tops.some(top => fits(card, top)))) return false;
    // 列を空けて役に立つのは、そこへ移したい K があるときだけ
    const kingWaiting = talon.some(card => rankOf(card) === KING)
        || game.tableau.some(pile => pile.down.length && pile.up.length && rankOf(pile.up[0]) === KING);
    for (let i = 0; i < PILES; i++) {
        const { up, down } = game.tableau[i];
        if (!up.length) continue;
        if (toFoundation(up.at(-1))) return false;
        for (let j = 0; j < PILES; j++) {
            if (j === i) continue;
            // 表の札をまとめて動かす（伏せた札のない列の K を、空いた列へ移すだけの手は数えない）
            if (fits(up[0], tops[j]) && (down.length || (tops[j] !== undefined && kingWaiting))) return false;
            // 途中から動かす：出てくる札に、することがあるとき
            for (let m = 1; m < up.length; m++) {
                if (tops[j] === undefined || !stacksOn(up[m], tops[j])) continue;
                const exposed = up[m - 1];
                if (toFoundation(exposed) || talon.some(card => stacksOn(card, exposed))
                    || game.tableau.some((pile, k) => k !== i && pile.down.length && pile.up.length && stacksOn(pile.up[0], exposed))) return false;
            }
        }
    }
    return true;
}

// 山札を1周した直後で、進められる手がないか（知らせは、最後に札を動かしてから1周したときの1回だけ）
export function stuckAfterLap(game) {
    let draws = 0;
    while (draws < game.commands.length && game.commands[game.commands.length - 1 - draws].type === 'draw') draws++;
    const total = game.stock.length + game.waste.length;
    const lap = total ? Math.ceil(total / game.draw) + 1 : 0;
    return draws === lap && noProgressLeft(game);
}

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${RANK_LABELS[rankOf(card)]}`;

// 操作を短い文にする（game は、操作を打つ前の局面）
export function commandText(game, command) {
    if (command.type === 'draw') return game.stock.length ? '山札をめくる' : 'めくった札を山札に戻す';
    const cards = cardsAt(game, command.from, command.count ?? 1);
    const name = cards ? cardText(cards[0]) : '札';
    const many = cards && cards.length > 1 ? `から${cards.length}枚` : '';
    if (command.to === 'f' || command.to.startsWith('f')) return `${name} を組札へ`;
    const target = game.tableau[Number(command.to.slice(1))].up;
    return target.length ? `${name}${many} を ${cardText(target[target.length - 1])} の上へ` : `${name}${many} を空いた列へ`;
}
