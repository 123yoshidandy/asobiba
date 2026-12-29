/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や、場の札・ほかの人が捨てた札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 宣言：切り札ごとに、手札の強さ（マイティ・ジョーカー・正ジャック・裏ジャック・切り札の A K Q・長さ・ほかの A）から、
 *   取れそうな絵札の枚数を見積もる（宣言の目安）。今の宣言より1つ強い宣言が、見積もりの範囲なら宣言し、超えるならパスする
 * - 捨てる：特別な札・切り札・絵札は残し、絵札のない短いマークを捨てきって、切り札で取れるようにする
 * - 副官の指名：マイティ → 正ジャック → ジョーカー → 裏ジャック → 切り札の A … の順に、自分が持たない最強の札
 * - 出す（点の見積もり。ヒントと、つよいの試し打ちに足す値）：出せる札ごとに、「そのトリックの絵札の枚数 × (自分の側が取る見込み × 2 − 1) − 札を残す価値」を比べて、一番高い札を出す
 *   - 自分の側が取る見込みは、あとから出す人が上回る確率（出ていない札と、手札の枚数から求める）と、味方である確率で決める
 *   - 味方の取るトリックには絵札を足し、取れないトリックには弱い札を捨てる。強い札は、絵札が多いトリックに取っておく
 *   - ジョーカーで始めるときは、絵札が出やすいマークを選ぶ
 * - easy（やさしい）は、ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、基本の戦略だけで出す（出た札は覚えない）：
 *   始める：ナポレオンの側は、切り札を3枚以上持てば切り札、なければ切り札以外の A。守る側は、弱い札
 *   続ける：相手が取りそうなら、絵札が乗っているときに一番安い札で取る。味方が取りそうなら、絵札を足す。ほかは弱い札を捨てる。ときどき誤る
 * - strong（つよい）は、見えていない札を配り直し、出せる札ごとにラウンドの終わりまで試し打ちして選ぶ（search.js）。上の見込みの点も足して比べる。
 *   出た札と捨てた札を数え、持たないマークをのぞき、副官を推理して配る。宣言・捨てる・指名は、上の目安で決める
 * - ヒントは、試し打ちをせず、上の見込みの計算で選ぶ
 */

import {
    SUITS, JOKER, NO_TRUMP, MIN_BID, MAX_BID, PLAYERS, DECK,
    suitOf, rankOf, isFace, facesIn, mightyOf, rightJackOf, leftJackOf, trumpOfSuit, trickWinner, leadSuitOf
} from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

const STRONG = { memory: true, blunder: 0, bidNoise: 0, bidShift: 0.6 };

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { basic: true, memory: false, blunder: 0.15, bidNoise: 1.5 },
    // search：試し打ちの回数の合計・最初に全部の候補に使う割合・残す候補の数・読みの中でたらめに打つ割合・ナポレオンに切り札を寄せる重み・点の見積もりを足す重み
    strong: { ...STRONG, search: { rollouts: 3000, first: 0.4, keepers: 3, noise: 0.2, napoleon: 3, prior: 0.3 } },
    hint: STRONG, // ヒントの決め方（試し打ちをしない。選べる強さではない）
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

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    const random = cpuRandom(game, seat);
    switch (view.phase) {
    case 'bid': return decideBid(view, random, profile);
    case 'discard': return { type: 'discard', cards: decideDiscard(view, random, profile) };
    case 'adjutant': return { type: 'adjutant', card: decideAdjutant(view, random, profile) };
    default: return decidePlay(view, random, profile);
    }
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    switch (game.phase) {
    case 'bid': return game.applyCommand(seat, { type: 'pass' });
    case 'discard': return game.applyCommand(seat, { type: 'discard', cards: game.players[seat].hand.slice(-3) });
    case 'adjutant': return game.applyCommand(seat, { type: 'adjutant', card: 'AS' });
    default: {
        const card = game.legalFor(seat)[0];
        return game.applyCommand(seat, card === JOKER && game.trick.length === 0 ? { type: 'play', card, suit: 'S' } : { type: 'play', card });
    }
    }
}

// ---- 宣言 ----

// 手札の強さ（suit：切り札のマークか 'N'）。取れそうな絵札を数えるための、おおよその点
export function handPower(hand, suit) {
    const trump = trumpOfSuit(suit);
    const mighty = mightyOf(trump);
    const rj = rightJackOf(trump);
    const lj = leftJackOf(trump);
    const has = (c) => hand.includes(c);
    let power = 0;
    if (has(mighty)) power += 2.0;
    if (has(JOKER)) power += 1.8;
    if (trump) {
        if (has(rj)) power += 1.6;
        if (has(lj)) power += 1.1;
        const trumps = hand.filter(c => c !== JOKER && suitOf(c) === trump && c !== mighty && c !== rj && c !== lj);
        trumps.forEach(c => {
            const r = rankOf(c);
            power += r === 14 ? 1.0 : r === 13 ? 0.8 : r === 12 ? 0.6 : r === 10 ? 0.4 : 0.25;
        });
        power += Math.max(0, trumps.length + (has(rj) ? 1 : 0) + (has(lj) ? 1 : 0) - 3) * 0.5;
    }
    hand.forEach(c => {
        if (c === JOKER || c === mighty || c === lj || (trump && suitOf(c) === trump)) return;
        const r = rankOf(c);
        power += r === 14 ? (trump ? 0.9 : 1.3) : r === 13 ? 0.35 : isFace(c) ? 0.1 : 0;
    });
    return power;
}

export const BID_BASE = 8.8;
export const BID_SCALE = 0.95;
// 取れそうな絵札の枚数（宣言の目安）
export const estimateFaces = (hand, suit) => BID_BASE + handPower(hand, suit) * BID_SCALE - (suit === NO_TRUMP ? 0.6 : 0);

// 次に宣言できる、いちばん小さい枚数（なければ null）
function neededCount(highest, suit) {
    if (!highest) return MIN_BID;
    const count = suit === NO_TRUMP && highest.suit !== NO_TRUMP ? highest.count : highest.count + 1;
    return count > MAX_BID ? null : count;
}

export function decideBid(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const legalBids = [];
    for (const suit of [...SUITS, NO_TRUMP]) {
        const count = neededCount(view.highest, suit);
        if (count !== null) legalBids.push({ count, suit });
    }
    if (profile.random) {
        // 宣言は4回に1回。残りはパス
        if (legalBids.length > 0 && random() < 0.25) {
            const pick = legalBids[Math.floor(random() * legalBids.length)];
            return { type: 'bid', ...pick };
        }
        return { type: 'pass' };
    }
    const noise = (random() * 2 - 1) * profile.bidNoise;
    const relief = Math.min(2, view.redeals); // 続けて流れたら、少し強気にする
    // 見積もりが一番高いマークで、今の宣言より1つ強い宣言が見積もりの範囲に入るなら、宣言する
    let best = null;
    for (const bid of legalBids) {
        const est = estimateFaces(view.hand, bid.suit) + noise + relief + (profile.bidShift ?? 0);
        if (est >= bid.count && (!best || est > best.est)) best = { ...bid, est };
    }
    if (!best) return { type: 'pass' };
    // 最初の宣言は、見積もりより少し控えめに始める
    const count = view.highest ? best.count : Math.max(best.count, Math.floor(best.est) - 2);
    return { type: 'bid', count, suit: best.suit };
}

// ---- 捨てる・指名する ----

export function decideDiscard(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const hand = view.hand;
    if (profile.random) return [...hand].sort(() => random() - 0.5).slice(0, 3);
    const trump = trumpOfSuit(view.contract.suit);
    const special = [mightyOf(trump), rightJackOf(trump), leftJackOf(trump), JOKER];
    const suitCards = (suit) => hand.filter(c => c !== JOKER && suitOf(c) === suit);
    const keep = (card) => {
        if (special.includes(card)) return 100;
        const suit = suitOf(card);
        const rank = rankOf(card);
        if (trump && suit === trump) return 50 + rank;
        const same = suitCards(suit);
        let value = isFace(card) ? 20 + rank : rank;
        // 絵札のない短いマークは捨てきって、切り札で取れるようにする
        if (trump && !same.some(isFace) && same.length <= 3) value -= (4 - same.length) * 2.5;
        return value + (random() * 2 - 1) * (profile.bidNoise ? 1.5 : 0);
    };
    return hand.map(card => ({ card, value: keep(card) })).sort((a, b) => a.value - b.value).slice(0, 3).map(x => x.card);
}

export function decideAdjutant(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const trump = trumpOfSuit(view.contract.suit);
    const owned = new Set([...view.hand, ...view.discards]);
    if (profile.random) return DECK[Math.floor(random() * DECK.length)];
    const order = [mightyOf(trump), rightJackOf(trump), JOKER, leftJackOf(trump)];
    if (trump) order.push(`A${trump}`, `K${trump}`, `Q${trump}`);
    order.push('AH', 'AD', 'AC', 'AS');
    const target = order.filter(Boolean).find(card => !owned.has(card));
    // 強い札を全部持っているなら、自分ひとりで戦う
    return target ?? mightyOf(trump);
}

// ---- 出す ----

// k枚を持つ人が、n枚の中の h 枚のうち、少なくとも1枚を持つ確率
function atLeastOne(n, k, h) {
    if (h <= 0 || n <= 0 || k <= 0) return 0;
    if (k >= n) return 1;
    let none = 1;
    for (let i = 0; i < h; i++) none *= Math.max(0, n - k - i) / (n - i);
    return 1 - none;
}

// 札を残す価値（あとで取れる絵札の見込み）
function holdCost(card, trump) {
    if (card === mightyOf(trump)) return 2.4;
    if (card === rightJackOf(trump)) return 2.0;
    if (card === JOKER) return 2.0;
    if (card === leftJackOf(trump)) return 1.6;
    const rank = rankOf(card);
    if (trump && suitOf(card) === trump) return rank === 14 ? 1.2 : rank === 13 ? 0.9 : rank === 12 ? 0.7 : 0.35 + rank / 40;
    return rank === 14 ? 0.8 : rank === 13 ? 0.4 : rank / 60;
}

// 見えている札と、持たないマークと、出ていない札
function look(view, profile) {
    const seen = new Set([...view.hand, ...view.trick.map(t => t.card)]);
    const voids = Array.from({ length: PLAYERS }, () => new Set());
    if (profile.memory) {
        view.played.forEach(c => seen.add(c));
        view.discards.forEach(c => seen.add(c));
        const note = (plays, leadSuit) => plays.slice(1).forEach(p => {
            if (p.card !== JOKER && suitOf(p.card) !== leadSuit) voids[p.seat].add(leadSuit);
        });
        view.history.forEach(h => note(h.plays, h.leadSuit));
        if (view.trick.length > 0) note(view.trick, leadSuitOf(view.trick));
    }
    return { unseen: DECK.filter(c => !seen.has(c)), voids };
}

// 副官である見込み（ナポレオンと自分をのぞく席ごと）
function adjutantOdds(view, voids, profile) {
    const nap = view.contract.seat;
    const weight = Array(PLAYERS).fill(0);
    for (let x = 0; x < PLAYERS; x++) if (x !== nap && x !== view.you) weight[x] = 1;
    if (profile.memory) {
        const named = view.adjutantMode === 'card' ? view.adjutantCard : null;
        if (named && named !== JOKER) for (let x = 0; x < PLAYERS; x++) if (voids[x].has(suitOf(named))) weight[x] = 0;
        // ナポレオンの取るトリックに絵札を足した人は怪しい。ナポレオンの側と争って取った人は、味方らしくない
        view.history.forEach(h => {
            const napFirst = h.plays.findIndex(p => p.seat === nap);
            h.plays.forEach((p, i) => {
                if (p.seat === nap || weight[p.seat] === 0) return;
                if (h.winner === nap && isFace(p.card)) weight[p.seat] *= 1.6;
                else if (h.winner === p.seat && napFirst >= 0 && napFirst < i) weight[p.seat] *= 0.4;
            });
        });
    }
    const total = weight.reduce((s, w) => s + w, 0);
    return total > 0 ? weight.map(w => w / total) : weight.map((_, x) => (x !== nap && x !== view.you ? 1 / (PLAYERS - 2) : 0));
}

// 各席が味方である確率（自分は 1）
function allyOdds(view, voids, profile) {
    const nap = view.contract.seat;
    const me = view.you;
    const ally = Array(PLAYERS).fill(0);
    ally[me] = 1;
    if (view.youAdjutant) {
        ally[nap] = 1;
        return ally;
    }
    if (view.revealed) {
        // 副官がわかっている
        if (me === nap) {
            if (view.adjutant !== null && view.adjutant !== undefined) ally[view.adjutant] = 1;
        } else {
            ally[nap] = 0;
            for (let x = 0; x < PLAYERS; x++) if (x !== nap && x !== me) ally[x] = x === view.adjutant ? 0 : 1;
        }
        return ally;
    }
    if (me === nap && view.youAlone) return ally;
    const odds = adjutantOdds(view, voids, profile);
    if (me === nap) {
        for (let x = 0; x < PLAYERS; x++) if (x !== me) ally[x] = odds[x];
    } else {
        for (let x = 0; x < PLAYERS; x++) if (x !== me && x !== nap) ally[x] = 1 - odds[x];
    }
    return ally;
}

// ふつう：基本の戦略で、出す札を決める
function decideBasic(view, random) {
    const me = view.you;
    const nap = view.contract.seat;
    const trump = trumpOfSuit(view.contract.suit);
    const ctx = { trump, rules: view.rules };
    const legal = view.legal;
    const trick = view.trick;
    const special = new Set([mightyOf(trump), rightJackOf(trump), leftJackOf(trump), JOKER]);
    const napSide = me === nap || view.youAdjutant;
    const adjutant = view.revealed ? view.adjutant : null;
    const isAlly = (x) => (x === me ? true : napSide ? x === nap || x === adjutant : x !== nap && x !== adjutant);
    const lowest = (cards) => cards.reduce((a, b) => (holdCost(b, trump) < holdCost(a, trump) ? b : a));
    const highest = (cards) => cards.reduce((a, b) => (holdCost(b, trump) > holdCost(a, trump) ? b : a));
    const isTrump = (c) => trump && c !== JOKER && suitOf(c) === trump;
    const plain = legal.filter(c => !special.has(c) && !isTrump(c));
    const weak = legal.filter(c => !special.has(c) && !isFace(c) && !isTrump(c));

    if (trick.length === 0) {
        if (napSide) {
            const trumps = legal.filter(c => isTrump(c) && c !== mightyOf(trump));
            if (trump && trumps.length >= 3) return trumps.includes(rightJackOf(trump)) ? rightJackOf(trump) : highest(trumps);
            const aces = legal.filter(c => c !== JOKER && rankOf(c) === 14 && c !== mightyOf(trump) && !isTrump(c));
            if (aces.length > 0) return aces[Math.floor(random() * aces.length)];
        }
        const pool = weak.length > 0 ? weak : plain.length > 0 ? plain : legal;
        return lowest(pool);
    }

    const current = trickWinner(trick, ctx);
    const table = facesIn(trick.map(t => t.card));
    const last = trick.length === PLAYERS - 1;
    if (current !== me && isAlly(current)) {
        // 味方が取るトリックには、絵札を足す
        const feed = plain.filter(isFace);
        if (feed.length > 0 && (last || special.has(trick.find(t => t.seat === current).card))) return highest(feed);
        return lowest(weak.length > 0 ? weak : legal);
    }
    const wins = legal.filter(c => trickWinner([...trick, { seat: me, card: c }], ctx) === me);
    if (wins.length > 0) {
        const cheapest = lowest(wins);
        const cost = holdCost(cheapest, trump);
        if (cost <= 0.9 ? table > 0 || last : table >= 2 || (last && table >= 1)) return cheapest;
    }
    return lowest(weak.length > 0 ? weak : legal);
}

// 出す札（と、ジョーカーで始めるときのマーク）を決める
export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 0) return null;
    const leading = view.trick.length === 0;
    const asPlay = (card, suit) => (card === JOKER && leading ? { type: 'play', card, suit: suit ?? SUITS[Math.floor(random() * SUITS.length)] } : { type: 'play', card });
    if (legal.length === 1 && !(leading && legal[0] === JOKER)) return asPlay(legal[0]);
    profile = resolve(profile, random);
    if (profile.random || random() < profile.blunder) return asPlay(legal[Math.floor(random() * legal.length)]);

    if (profile.basic) return asPlay(decideBasic(view, random), undefined);

    const me = view.you;
    const trump = trumpOfSuit(view.contract.suit);
    const ctx = { trump, rules: view.rules };
    const { unseen, voids } = look(view, profile);
    const ally = allyOdds(view, voids, profile);
    const napSide = me === view.contract.seat || ally[view.contract.seat] === 1;
    const trumpsLeft = trump ? unseen.filter(c => c !== JOKER && suitOf(c) === trump).length : 0;
    const myTrumps = trump ? view.hand.filter(c => c !== JOKER && suitOf(c) === trump).length : 0;
    const factor = Math.max(0, view.hand.length - 1) / 9;

    const candidates = legal.flatMap(card => (card === JOKER && leading ? SUITS.map(suit => ({ card, suit })) : [{ card }]));
    const scored = [];
    for (const cand of candidates) {
        const play = { seat: me, card: cand.card, ...(cand.suit ? { suit: cand.suit } : {}) };
        const after = [...view.trick, play];
        const leadSuit = leadSuitOf(after);
        const winner = trickWinner(after, ctx);
        const remaining = Array.from({ length: PLAYERS - after.length }, (_, i) => (me + 1 + i) % PLAYERS);
        let enemyNone = 1;
        let allyNone = 1;
        for (const x of remaining) {
            const pool = unseen.filter(u => u === JOKER || !voids[x].has(suitOf(u)));
            const n = pool.length;
            const k = view.players[x].count;
            let free = 0;
            let cond = 0;
            for (const u of pool) {
                if (trickWinner([...after, { seat: x, card: u }], ctx) !== x) continue;
                if (u === JOKER || suitOf(u) === leadSuit) free++;
                else cond++;
            }
            const sameSuit = pool.filter(u => u !== JOKER && suitOf(u) === leadSuit).length;
            const pVoid = voids[x].has(leadSuit) ? 1 : 1 - atLeastOne(n, k, sameSuit);
            const beat = 1 - (1 - atLeastOne(n, k, free)) * (1 - pVoid * atLeastOne(n, k, cond));
            enemyNone *= 1 - (1 - ally[x]) * beat;
            allyNone *= 1 - ally[x] * beat;
        }
        const keep = ally[winner] * enemyNone + (1 - ally[winner]) * (1 - allyNone);
        let faces = facesIn(after.map(t => t.card));
        // ジョーカーで始めるときは、絵札が出やすいマークで、ほかの人に出させる
        if (cand.card === JOKER && cand.suit) {
            const inSuit = unseen.filter(u => u !== JOKER && suitOf(u) === cand.suit);
            if (inSuit.length > 0) faces += 4 * 0.8 * (inSuit.filter(isFace).length / inSuit.length);
        }
        let value = faces * (2 * keep - 1) - holdCost(cand.card, trump) * factor - rankOf(cand.card) * 0.002;
        // ナポレオンの側は、切り札で始めて、相手の切り札を出させる
        if (leading && napSide && trump && suitOf(cand.card) === trump && myTrumps >= 3) value += 0.6 * (trumpsLeft / (trumpsLeft + 2));
        scored.push({ ...cand, value });
    }
    if (profile.search) {
        const weighted = scored.map(c => ({ card: c.card, suit: c.suit, prior: profile.search.prior * c.value }));
        const odds = view.revealed || view.youAdjutant || view.youAlone ? Array(PLAYERS).fill(0) : adjutantOdds(view, voids, profile);
        const chosen = choose(view, weighted, voids, odds, random, profile.search);
        return asPlay(chosen.card, chosen.suit);
    }
    const best = scored.reduce((a, b) => (b.value > a.value ? b : a));
    return asPlay(best.card, best.suit);
}

// ヒント：人が操作する番（宣言・捨てる・指名・出す）に、揺れのない見込みの計算が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
