/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回の呼び出しで1つの操作（置く・つなげる・番を終える）を返す。番が続くあいだ、同じ判断を繰り返す
 * - easy（やさしい）：ほとんどでたらめに選び（番を終える手も混ぜる）、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）：K は角へ、列はつなげて、残りは大きい札から置く。ときどき（4回に1回）でたらめな手を選ぶ
 * - strong（つよい）：この番にできる手の並べ方をすべて調べ（同じ盤面は1つにまとめる）、残りの点数が一番少なくなり、
 *   相手に置かれやすい形を残さない終わり方を候補にし、
 *   見えていない札（山札と相手の手札）を何度も配り直して、回の終わりまで打ち比べて選ぶ（search.js）
 * - ヒントは、打ち比べをせず、この番の終わりの盤面の見積もりだけで選ぶ
 */

import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { DECK, listMoves, topOf, fits, handPoints, cardPoints, isKing } from './game.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { blunder: 0.25 },
    // rollout：試し打ちの回数の合計・最初に全部の候補に使う割合・残す候補の数・調べる候補の数・読みの中の打ち方
    //（空いた辺に置かない割合・揺れ・続きを持つ札の重み）・ほかの人の得点を引く重み・残りの点を引く重み・最後の回の勝ちの加点・盤面の見積もりを足す重み
    strong: { search: true, rollout: { rollouts: 2500, first: 0.4, keepers: 3, width: 6, hold: 0.5, noise: 2, follow: 3, against: 0.4, rest: 0.2, win: 30, prior: 0.5 } },
    hint: { search: true }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const END = { type: 'end' };

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、番を終える（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, END);
}

// ---- 決める ----

export function decide(view, random, profile = PROFILES.normal) {
    const moves = view.moves;
    profile = resolve(profile, random);
    if (profile.random) return pickRandom(moves, random);
    if (profile.blunder && random() < profile.blunder) return pickRandom(moves, random);
    if (profile.search) return searchTurn(view, random, profile.rollout);
    return basicPlay(view, random);
}

// でたらめ：出せる手と「番を終える」から等しい確率で選ぶ（出せる手がなければ番を終える）
function pickRandom(moves, random) {
    const index = Math.floor(random() * (moves.length + 1));
    return index < moves.length ? moves[index] : END;
}

// 手の良さ（基本の戦略）：K を角へ → 列をつなげる → 大きい札から置く
function basicScore(move, view) {
    if (move.type === 'move') return 50 + view.piles[move.from].length;
    if (isKing(move.card)) return 100;
    // 空いた辺には、大きい札を置く（置き場を無駄にしないよう、辺に置くのは続けられる札がないときだけ）
    const empty = view.piles[move.slot].length === 0;
    return cardPoints(move.card) - (empty ? 6 : 0);
}

function basicPlay(view, random) {
    if (view.moves.length === 0) return END;
    let best = null;
    let bestScore = -Infinity;
    for (const move of view.moves) {
        const score = basicScore(move, view) + random() * 0.5; // 同じ良さなら、毎回同じにならないように
        if (score > bestScore) {
            bestScore = score;
            best = move;
        }
    }
    return best;
}

// ---- つよい：この番の手の並べ方を調べる ----

const MAX_STATES = 6000;

// 盤面の写し（列は札の並び、手札は札の集まり）。手を当てて新しい盤面を返す
function apply(state, move) {
    const piles = state.piles.slice();
    if (move.type === 'place') {
        piles[move.slot] = [...piles[move.slot], move.card];
        return { piles, hand: state.hand.filter(c => c !== move.card) };
    }
    piles[move.to] = [...piles[move.to], ...piles[move.from]];
    piles[move.from] = [];
    return { piles, hand: state.hand };
}

const keyOf = (state) => `${state.hand.join('')}/${state.piles.map(p => p.join('')).join(',')}`;

// 番の終わりの盤面の良さ：残りの点数が少ないほど良い。出し切れれば最高。相手に置かれやすい札を残さない
export function evaluate(state, ctx) {
    if (state.hand.length === 0) return 10000;
    let score = -handPoints(state.hand);
    // 相手が持っているかもしれない札（見えていない札）のうち、いまの列の末尾に置けるもの
    const seen = new Set([...state.hand, ...state.piles.flat()]);
    const unseen = DECK.filter(card => !seen.has(card));
    const share = unseen.length === 0 ? 0 : ctx.oppCards / unseen.length; // 見えていない札を、相手が持っている確率
    for (const pile of state.piles) {
        if (pile.length === 0) continue;
        const top = topOf(pile);
        for (const card of unseen) if (fits(card, top)) score -= 1.2 * share * cardPoints(card);
    }
    // 空いた辺には、相手が何でも置ける
    const emptyEdges = state.piles.slice(0, 4).filter(p => p.length === 0).length;
    score -= emptyEdges * -0.9 * share * 5;
    return score;
}

function searchTurn(view, random, rollout) {
    // 相手が次の番までに使える札：いま持っている札と、次の番に引く1枚ずつ
    const ctx = { oppCards: view.players.reduce((sum, p) => sum + (p.id === view.you ? 0 : p.count + (view.deckCount > 0 ? 1 : 0)), 0) };
    const start = { piles: view.piles.map(p => [...p]), hand: [...view.hand] };
    const seenStates = new Map([[keyOf(start), start]]);
    let best = { score: evaluate(start, ctx), move: END, tie: random() };
    const queue = [start];
    const ends = [{ state: start, score: best.score, move: END }]; // 番の終わり方の候補（試し打ちで比べる）
    const firstOf = new Map([[keyOf(start), null]]); // 盤面 → そこへ着く最初の手
    while (queue.length > 0 && seenStates.size < MAX_STATES) {
        const state = queue.shift();
        const key = keyOf(state);
        for (const move of listMoves(state.hand, state.piles)) {
            const next = apply(state, move);
            const nextKey = keyOf(next);
            if (seenStates.has(nextKey)) continue;
            seenStates.set(nextKey, next);
            const origin = firstOf.get(key) ?? move;
            firstOf.set(nextKey, origin);
            const score = evaluate(next, ctx);
            ends.push({ state: next, score, move: origin });
            const tie = random();
            if (score > best.score + 1e-9 || (Math.abs(score - best.score) <= 1e-9 && best.move !== END && tie > best.tie)) {
                best = { score, move: origin, tie };
            }
            queue.push(next);
        }
    }
    // 出し切れるなら、そのまま出す
    if (!rollout || best.score >= 10000 || ends.length === 1) return best.move;
    ends.sort((a, b) => b.score - a.score);
    const list = ends.slice(0, rollout.width);
    if (!list.some(c => c.move === END)) list.push(ends.find(c => c.move === END));
    // どの候補も最初の手が同じなら、比べなくてよい
    if (list.every(c => c.move === list[0].move)) return list[0].move;
    const candidates = list.map(c => ({ ...c.state, acted: view.acted || c.move !== END }));
    return list[choose(view, candidates, list.map(c => rollout.prior * c.score), random, rollout)].move;
}

// ヒント：人が操作する番に、CPU（読みのある設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
