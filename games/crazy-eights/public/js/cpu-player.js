/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 出す札の選び方
 * - つよい：見えない札を何度も配り直し、候補の手（出せる札・8のスート・山札から引く・パス）ごとに
 *   局の終わりまで打って、勝ちの見込みがいちばん高い手を選ぶ（search.js）。引いたことから分かる持っていないスート（lacks）は守って配る。
 *   手札が1枚なら、そのまま出す
 *   「重ねて出す」「手札の交換」を使うときも、重ね方・交換の相手ごとに読む。ただし4人で「重ねて出す」だけのときと、ヒントは、
 *   読まずに、出したあとの手札を点数で比べる（WEIGHTS）：
 *   次の自分の番に出せる見込み、8の温存、次の人が出せなくなりやすいスート、3局戦では点の大きい札を早く出す
 * - ふつう：8のほかに出せる札があれば、8は出さない。8を出すときは、手札に最も多いスートにする。あとは、出せる札から選ぶ
 *   （半分は、出したあとに同じスートが手札に多く残る札）
 * - やさしい：始めたばかりの人のように、8はすぐ出し（指定するスートは考えない）、ほかは一番小さい札から出す。3割は、出せる札から無作為
 *
 * 重ねて出す：つよいは、全部重ねて、一番上の札を点数で比べる（8は1枚だけとも比べる）。ふつうは全部重ねる（8は上がれるときだけ）。
 * 手札の交換：つよいは、交換で減る枚数で決め、相手は手札の少ない人。ふつうは、手札が増える交換を避ける
 *
 * 出せる札があるときの「引く」は、つよいの読みだけが選ぶ。ふつう・やさしいは、出せる札がないときだけ引く
 * ヒントは、選んだ強さに左右されない（ふつうの決まりでは、つよいと同じ読み）
 */

import { SUITS, RANKS, DECK, EXCHANGE, ROTATE, rankOf, suitOf, isWild, isPlayable, pointsOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { evaluate } from './search.js';

export const PROFILES = {
    easy: { kind: 'easy', randomRate: 0.3 }, // 8 はすぐ出し、弱い札から出す。randomRate の割合は、出せる札から無作為
    normal: { kind: 'normal' },
    // wide：重ねて出す・手札の交換を使うときも、読んで選ぶ
    strong: { kind: 'strong', wide: true },
    hint: { kind: 'strong' }, // ヒントの決め方（重ね・交換があるときは、手札の点数で比べる。選べる強さではない）
    random: { kind: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();


// 今動かす CPU の席
export function cpuActors(game) {
    if (game.isOver() || game.turn === null) return [];
    return game.players[game.turn]?.isCPU ? [game.turn] : [];
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + 1) * 7919, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logTotal, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];
const without = (hand, card) => { const i = hand.indexOf(card); return hand.filter((_, j) => j !== i); };
const countSuit = (hand, suit) => hand.filter(c => !isWild(c) && suitOf(c) === suit).length;

// 手札に最も多いスート（同数ならランダム）
function bestSuit(hand, random) {
    const counts = SUITS.map(s => countSuit(hand, s));
    const max = Math.max(...counts);
    return pick(SUITS.filter((_, i) => counts[i] === max), random);
}

// ---- つよいの見積もり ----

// 見えていない札（自分の手札と場に出た札以外）
export function unseenCards(view) {
    const known = new Set([...view.hand, ...view.discards]);
    return DECK.filter(card => !known.has(card));
}

// seat の人が、場の札（rank）と宣言されたスート（suit）に対して、出せる札を持っている確率の見積もり
export function chanceCanPlay(view, seat, rank, suit, unseen = unseenCards(view)) {
    const lacks = view.lacks[seat] ?? [];
    // 持っていないと分かるスートの札は、その人の手札にない
    const pool = unseen.filter(card => !lacks.includes(suitOf(card)));
    const count = Math.min(view.players[seat].count, pool.length);
    if (count === 0) return 0;
    const good = pool.filter(card => isWild(card) || rankOf(card) === rank || suitOf(card) === suit).length;
    // 出せる札が1枚もない確率（超幾何分布）
    let none = 1;
    for (let i = 0; i < count; i++) none *= Math.max(0, pool.length - good - i) / (pool.length - i);
    return 1 - none;
}

// 手札が、どんな場の札にも出せる見込み（8があれば確実。スートと数字が散らばっているほど高い）
function cover(hand) {
    if (hand.some(isWild)) return 1;
    const suits = new Set(hand.map(suitOf)).size;
    const ranks = new Set(hand.map(rankOf)).size;
    return 1 - (1 - suits / 4) * (1 - ranks / 13);
}

// 場の札（rank・suit）から、手札を続けて出せる最大の枚数（場が変わらないとき、何枚つながるか）
// 手札が多いと数えきれないので、CHAIN_MAX 枚までのときだけ見る（それ以上は null）
const CHAIN_MAX = 7;
export function chainLength(hand, rank, suit) {
    if (hand.length > CHAIN_MAX) return null;
    const memo = new Map();
    const next = (mask, topRank, topSuit) => {
        const key = mask * 64 + SUITS.indexOf(topSuit) * 16 + RANKS_INDEX[topRank];
        if (memo.has(key)) return memo.get(key);
        let best = 0;
        hand.forEach((card, i) => {
            if (mask & (1 << i)) return;
            if (!isPlayable(card, `${topRank}X`, topSuit)) return;
            const used = mask | (1 << i);
            // 8は、続きが最も長くなるスートを宣言する
            const suits = isWild(card) ? SUITS : [suitOf(card)];
            suits.forEach(declared => { best = Math.max(best, 1 + next(used, rankOf(card), declared)); });
        });
        memo.set(key, best);
        return best;
    };
    return next(0, rank, suit);
}
const RANKS_INDEX = Object.fromEntries(RANKS.map((r, i) => [r, i]));

// ふつうが、手札の偏りを見て選ぶ割合
export const TUNING = { normalCare: 0.5 };

// つよいの点数の重み（cpu-match で比べて決めた）
export const WEIGHTS = { dump: 0.1, burnWild: 6, keepWild: 6, deny: 1, play: 20, dumpHot: 0.3, chain: 60, swapBase: 40, swapCard: 12 };

// 次の席の人の手札が少ないほど、出せなくさせる値打ちが大きい
const denyWeight = (count) => (count <= 1 ? 60 : count === 2 ? 26 : count === 3 ? 11 : 4);

// ---- 重ねて出す・手札の交換 ----

const removeAll = (hand, cards) => hand.filter(c => !cards.includes(c));
const sameRank = (view, card) => (view.stack ? view.hand.filter(c => c !== card && rankOf(c) === rankOf(card)) : []);
const others = (view) => view.players.map((_, seat) => seat).filter(seat => seat !== view.you);
// 手札がいちばん少ない相手
const fewest = (view) => others(view).reduce((best, seat) => (view.players[seat].count < view.players[best].count ? seat : best));

// この札を出すと起きる手札の交換で、自分が持つことになる枚数（交換が起きなければ null）
function countAfter(view, card, rest) {
    if (!view.swap || rest.length === 0) return null;
    if (rankOf(card) === EXCHANGE) return view.players[fewest(view)].count;
    if (rankOf(card) === ROTATE) return view.players[(view.you + view.players.length - 1) % view.players.length].count;
    return null;
}

// card から始める出し方（1枚だけと、重ねるときは、どの札を一番上にするか）
function combos(view, card) {
    const group = sameRank(view, card);
    // 重ねられるときは全部出す（小分けに残すより勝ちやすい）。8は温存のため、1枚だけも比べる
    const all = group.map(top => [card, ...group.filter(c => c !== top), top]);
    return group.length === 0 || isWild(card) ? [[card], ...all] : all;
}

// 決めた札と宣言から、操作を作る
function playOf(view, cards, suit, target = null) {
    const [card, ...more] = cards;
    const command = { type: 'play', card, suit: isWild(card) ? suit : null };
    if (more.length > 0) command.more = more;
    if (view.swap && rankOf(card) === EXCHANGE && view.hand.length > cards.length) command.target = target ?? fewest(view);
    return command;
}

// cards を出して suit を宣言する手の点数（高いほどよい）。cards の最後が場の札になる
function scorePlay(view, cards, suit, unseen) {
    const rest = removeAll(view.hand, cards);
    if (rest.length === 0) return 1e6;
    const card = cards.at(-1);
    const next = (view.you + 1) % view.players.length;
    // 相手の手札が少ないときは、負けても点が少ないように、点の大きい札を早く出す
    // （1局戦は、勝ち負けだけで点は関係ないので、点の重みはなし）
    const hot = view.players.some((p, seat) => seat !== view.you && p.count <= 2);
    const dump = view.rounds === 1 ? 0 : WEIGHTS.dump + (hot ? WEIGHTS.dumpHot : 0);
    const points = cards.reduce((sum, c) => sum + pointsOf(c), 0);
    let score = 0;
    if (isWild(card)) {
        // 8は、手札が減るまで温存する（手札に残ると50点）。出すなら、次の人を止めたいときか、ほかに出す札がないとき
        score += points * dump - (rest.length >= 2 ? WEIGHTS.burnWild * cards.length : 0);
    } else {
        score += points * dump;
    }
    // 手札が入れ替わるなら、残す札は見ずに、枚数の得だけで決める
    const count = countAfter(view, card, rest);
    if (count !== null) return score + WEIGHTS.swapBase + WEIGHTS.swapCard * (rest.length - count) - WEIGHTS.keepWild * rest.filter(isWild).length;
    score += WEIGHTS.keepWild * rest.filter(isWild).length;
    const rivals = others(view);
    const chance = (seat) => chanceCanPlay(view, seat, rankOf(card), suit, unseen);
    score -= WEIGHTS.deny * denyWeight(view.players[next].count) * chance(next);
    // 次の自分の番に出せる見込み：全員が出せなければ場は変わらず、手札が今の札に合うか。だれかが出せば、手札全体のカバー率
    const stay = rivals.reduce((p, seat) => p * (1 - chance(seat)), 1);
    const hit = rest.some(c => isWild(c) || suitOf(c) === suit || rankOf(c) === rankOf(card)) ? 1 : 0;
    score += WEIGHTS.play * (stay * hit + (1 - stay) * cover(rest));
    // 場が変わらなければ、手札を何枚続けて出せるか（全部出し切れるなら、いちばん大きい）
    const chain = chainLength(rest, rankOf(card), suit);
    if (chain !== null) score += WEIGHTS.chain * stay * (chain / rest.length);
    return score;
}

// 候補は、出せる札（8はスートごと）と、引いたあとはパス、引く前は山札から引く（温存）
function decideSearch(view, legal, random) {
    const moves = legal.flatMap(card => (isWild(card) ? SUITS : [null]).map(suit => ({ type: 'play', card, suit })));
    if (view.hand.length === 1) return moves[0];
    if (view.drew) moves.push({ type: 'pass' });
    else if (view.drawCount > 0) moves.push({ type: 'draw' });
    if (moves.length === 1) return moves[0];
    const values = evaluate(view, moves, random);
    return moves[values.indexOf(Math.max(...values))];
}

// 重ねて出す・手札の交換があるときの読み：重ね方・スート・交換の相手ごとに比べる
function decideWide(view, legal, random) {
    const moves = legal.flatMap(card => combos(view, card).flatMap(cards => {
        const suits = isWild(cards.at(-1)) ? SUITS : [null];
        const exchange = view.swap && rankOf(card) === EXCHANGE && view.hand.length > cards.length;
        return suits.flatMap(suit => (exchange ? others(view) : [null]).map(target => ({ ...playOf(view, cards, suit, target), suit })));
    }));
    if (view.drew) moves.push({ type: 'pass' });
    else if (view.drawCount > 0) moves.push({ type: 'draw' });
    if (moves.length === 1) return moves[0];
    const values = evaluate(view, moves, random);
    return moves[values.indexOf(Math.max(...values))];
}

function decideStrong(view, legal, random, profile) {
    if (!view.swap && !view.stack) return decideSearch(view, legal, random);
    // 4人で「重ねて出す」だけのときは、読んでも差が出なかったので、手札の点数で比べる
    if (profile.wide && (view.swap || view.players.length <= 3)) return decideWide(view, legal, random);
    const unseen = unseenCards(view);
    let best = null;
    legal.forEach(card => {
        combos(view, card).forEach(cards => {
            const top = cards.at(-1);
            const suits = isWild(top) ? SUITS : [suitOf(top)];
            suits.forEach(suit => {
                const score = scorePlay(view, cards, suit, unseen) + random() * 0.01;
                if (!best || score > best.score) best = { cards, suit, score };
            });
        });
    });
    // 山札から引いた8を、まだ余裕があるときは温存する
    if (view.drew && isWild(best.cards[0]) && view.hand.length >= 3 && view.players.every((p, seat) => seat === view.you || p.count > 2)) {
        return { type: 'pass' };
    }
    return playOf(view, best.cards, best.suit);
}

// card と同じ数字をすべて重ねる。一番上は、残る手札に多いスートの札にする
function stackAll(view, card) {
    const group = sameRank(view, card);
    if (group.length === 0) return [card];
    const rest = removeAll(view.hand, [card, ...group]);
    const top = group.reduce((best, c) => (countSuit(rest, suitOf(c)) > countSuit(rest, suitOf(best)) ? c : best));
    return [card, ...group.filter(c => c !== top), top];
}

function decideNormal(view, legal, random) {
    let plain = legal.filter(card => !isWild(card));
    if (plain.length === 0) {
        const card = legal[0];
        // 8は、重ねて上がれるときだけ重ねる
        const all = [card, ...sameRank(view, card)];
        const cards = all.length === view.hand.length ? all : [card];
        return playOf(view, cards, bestSuit(removeAll(view.hand, cards), random));
    }
    // 手札が増える交換になる札は、ほかに出せる札があれば出さない
    const good = plain.filter(card => {
        const rest = removeAll(view.hand, stackAll(view, card));
        const count = countAfter(view, card, rest);
        return count === null || count <= rest.length;
    });
    if (good.length > 0) plain = good;
    // 半分は、出したあとに同じスートが手札に多く残る札を選ぶ。あとの半分は、出せる札から適当に選ぶ
    if (random() < TUNING.normalCare) {
        let best = null;
        plain.forEach(card => {
            const score = countSuit(without(view.hand, card), suitOf(card)) + random() * 1.5;
            if (!best || score > best.score) best = { card, score };
        });
        return playOf(view, stackAll(view, best.card), null);
    }
    return playOf(view, stackAll(view, pick(plain, random)), null);
}

function decideRandom(view, legal, random) {
    const card = pick(legal, random);
    const cards = view.stack && random() < 0.5 ? stackAll(view, card) : [card];
    const suit = isWild(card) ? pick(SUITS, random) : null;
    const target = view.swap && rankOf(card) === EXCHANGE ? pick(others(view), random) : null;
    return playOf(view, cards, suit, target);
}

// やさしい：始めたばかりの人のように、8 はすぐ出し（指定するスートは考えない）、ほかは一番小さい札から出す
function decideEasy(view, legal, random, profile) {
    if (random() < profile.randomRate) return decideRandom(view, legal, random);
    const eight = legal.find(isWild);
    if (eight) return decideRandom(view, [eight], random);
    const order = (card) => 'A23456789TJQK'.indexOf(rankOf(card));
    return decideNormal(view, [[...legal].sort((a, b) => order(a) - order(b))[0]], random);
}

// ビューだけから、手番の席の次の1手を決める
export function decide(view, random, profile = PROFILES.normal) {
    const legal = view.hand.filter(card => isPlayable(card, view.discards.at(-1), view.suit));
    if (legal.length === 0) return { type: view.drew ? 'pass' : 'draw' };
    if (profile.kind === 'easy') return decideEasy(view, legal, random, profile);
    if (profile.kind === 'strong') return decideStrong(view, legal, random, profile);
    if (profile.kind === 'normal') return decideNormal(view, legal, random);
    return decideRandom(view, legal, random);
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(viewOf(game, seat), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。手番でなければ何もしない
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || seat !== game.turn) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 決められなかったときは、必ず通る手を打つ
    const card = game.playable(seat)[0];
    if (card) return game.applyCommand(seat, { type: 'play', card, suit: isWild(card) ? SUITS[0] : null, target: (seat + 1) % game.players.length });
    return game.applyCommand(seat, { type: 'draw' }) || game.applyCommand(seat, { type: 'pass' });
}

// ヒント：自分の番に、おすすめの手を返す。その席から見えることだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
