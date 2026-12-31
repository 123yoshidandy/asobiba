/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札やスカートはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れや見えない札の配り直しには、手札や席から作った別の乱数を使う（記録の再現がずれないように）
 * - 3つの強さは、ビッドの見積もりの細かさ・ゲームと捨て札の選び方・プレイの読みの深さで差をつける
 *   - やさしい：ほとんどでたらめ（ビッドも、捨てる札も、ゲームの種類も、出す札も）。15% だけふつうの決め方で選ぶ
 *   - ふつう：ビッドと、ゲーム・捨て札の選びは、見えない札を少数（4・3組）配って模擬して決める（見積もりが粗く、ときどき外す）。
 *     プレイは、決まった打ち方（cpu-search.js の pickCard）に、ときどきの誤り（8%）を混ぜる。スカートは必ず拾う
 *   - つよい：ビッド・ゲームの選び（ハンドで遊ぶかも）は、多数（14・10組）の模擬で決める。プレイは、見えない札を配り直して最後まで模擬し
 *     （最初の状態ごとに最大12組。読みの打ち切りは、模擬した手の数）、一番よかった札を出す。空きスート（出されたスートを持たなかった席）と矛盾しないように配る
 * - ヒント（suggest）は、選んだ強さに関係なく「つよい」の決め方を使う
 */

import { GAME_TYPES, BID_VALUES, DECK, PLAYERS, nextBid, minGameValue, sumPoints, tallyWaste } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom, hashSeed } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import {
    IDX, toIdx, toCards, tableOf, makeState, cloneState, stepCard, rollout, pickCard, determinize, chooseDiscard,
    simulateDeclared, utilityFor, sumIdx
} from './cpu-search.js';

export const PROFILES = {
    easy: { name: 'easy', sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { name: 'normal', bidSamples: 6, bidThreshold: 0.65, gameSamples: 5, playSamples: 0, blunder: 0.08, canHand: false },
    strong: { name: 'strong', bidSamples: 30, bidThreshold: 0.7, gameSamples: 20, playSamples: 30, budget: 20000, blunder: 0, canHand: true },
    random: { name: 'random', random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function hashString(text) {
    return hashSeed(text);
}

// 判断の揺れの乱数（ゲームの乱数は使わない）
function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    view.habits = game.habits;
    const random = cpuRandom(game, seat);
    profile = resolve(profile, random);
    switch (view.phase) {
    case 'bid': return decideBid(view, seat, profile, random);
    case 'skat': return decideSkat(view, seat, profile, random);
    case 'discard': return decideDiscard(view, seat, profile, random);
    default: return { type: 'play', card: decidePlay(view, seat, profile, random) };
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
    if (game.phase === 'bid') return game.applyCommand(seat, { type: 'pass' });
    if (game.phase === 'skat') return game.applyCommand(seat, { type: 'take' });
    if (game.phase === 'discard') return game.applyCommand(seat, { type: 'discard', cards: game.players[seat].hand.slice(-2), game: 'G' });
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

// ---- ビッド ----

const rate = (hits, n) => hits / Math.max(1, n);

// 見えない22枚を配り直して、各ゲームを宣言者として遊んだときの勝ち率（スカートを拾い、決まった捨て方で捨てる）
function winRates({ hand10, seat, dealer, samples, random }) {
    const mine = toIdx(hand10);
    const unseen = DECK.map((_, i) => i).filter(i => !mine.includes(i));
    const others = [1, 2].map(k => (seat + k) % PLAYERS);
    const leader = (dealer + 1) % PLAYERS;
    const wins = Object.fromEntries(GAME_TYPES.map(g => [g, 0]));
    for (let s = 0; s < samples; s++) {
        const deal = determinize({ unseen, slots: others.map(o => ({ seat: o, count: 10 })), skatCount: 2, voids: {}, tab: tableOf('G'), random });
        const hand12 = [...hand10, ...toCards(deal.skat)];
        for (const game of GAME_TYPES) {
            const discard = chooseDiscard(hand12, game);
            const res = simulateDeclared({
                game, seat, leader, hand10: hand12.filter(c => !discard.includes(c)), discarded: discard, others: deal.hands,
                skatPts: sumPoints(discard), bid: 0, spitzenCards: hand12, isHand: false
            });
            if (res.won) wins[game]++;
        }
    }
    return Object.fromEntries(GAME_TYPES.map(g => [g, rate(wins[g], samples)]));
}

const ceilingCache = new Map();

// この手札で、ビッドできる上限（ビッドの値の並びのどれか。0 ならビッドしない）
function bidCeiling(view, seat, profile, random) {
    if (profile.random) {
        if (random() < 0.5) return 0;
        return BID_VALUES[Math.floor(random() * 4)];
    }
    const key = `${profile.name}|${view.dealer}|${seat}|${view.hand.join('')}`;
    if (ceilingCache.has(key)) return ceilingCache.get(key);
    const rates = winRates({ hand10: view.hand, seat, dealer: view.dealer, samples: profile.bidSamples, random: createRandom(hashString(key)) });
    let ceiling = 0;
    for (const game of GAME_TYPES) {
        if (rates[game] < profile.bidThreshold) continue;
        const value = minGameValue(game, view.hand, false);
        const top = BID_VALUES.filter(v => v <= value).at(-1) ?? 0;
        ceiling = Math.max(ceiling, top);
    }
    if (ceilingCache.size > 400) ceilingCache.clear();
    ceilingCache.set(key, ceiling);
    return ceiling;
}

function decideBid(view, seat, profile, random) {
    const b = view.bid;
    const ceiling = bidCeiling(view, seat, profile, random);
    if (b.expect === 'call') {
        if (profile.random) return nextBid(b.standing) && random() < 0.6 ? { type: 'bid', value: nextBid(b.standing) } : { type: 'pass' };
        return ceiling > b.standing ? { type: 'bid', value: ceiling } : { type: 'pass' };
    }
    if (b.expect === 'answer') {
        if (profile.random) return random() < 0.55 ? { type: 'bid' } : { type: 'pass' };
        return ceiling >= b.standing ? { type: 'bid' } : { type: 'pass' };
    }
    // decide：全員がパスしたあと、18でやるか
    if (profile.random) return random() < 0.5 ? { type: 'bid' } : { type: 'pass' };
    return ceiling >= BID_VALUES[0] ? { type: 'bid' } : { type: 'pass' };
}

// ---- スカートとゲームの決定 ----

const randomGame = (random) => GAME_TYPES[Math.floor(random() * GAME_TYPES.length)];

function decideSkat(view, seat, profile, random) {
    if (profile.random || !profile.canHand) return { type: 'take' };
    const hand10 = view.hand;
    const mine = toIdx(hand10);
    const unseen = DECK.map((_, i) => i).filter(i => !mine.includes(i));
    const others = [1, 2].map(k => (seat + k) % PLAYERS);
    const leader = (view.dealer + 1) % PLAYERS;
    const rnd = createRandom(hashString(`skat|${view.dealer}|${seat}|${hand10.join('')}|${view.bidValue}`));
    const take = Object.fromEntries(GAME_TYPES.map(g => [g, 0]));
    const hand = { ...take };
    for (let s = 0; s < profile.gameSamples; s++) {
        const deal = determinize({ unseen, slots: others.map(o => ({ seat: o, count: 10 })), skatCount: 2, voids: {}, tab: tableOf('G'), random: rnd });
        const hand12 = [...hand10, ...toCards(deal.skat)];
        for (const game of GAME_TYPES) {
            const discard = chooseDiscard(hand12, game);
            take[game] += simulateDeclared({
                game, seat, leader, hand10: hand12.filter(c => !discard.includes(c)), discarded: discard, others: deal.hands,
                skatPts: sumPoints(discard), bid: view.bidValue, spitzenCards: hand12, isHand: false
            }).delta;
            hand[game] += simulateDeclared({
                game, seat, leader, hand10, discarded: [], others: deal.hands,
                skatPts: sumIdx(deal.skat), bid: view.bidValue, spitzenCards: hand12, isHand: true
            }).delta;
        }
    }
    const best = (table) => GAME_TYPES.reduce((a, g) => (table[g] > table[a] ? g : a), GAME_TYPES[0]);
    const bt = best(take);
    const bh = best(hand);
    // ハンドは、拾ったときの見込みより、はっきりよいときだけ
    return hand[bh] > take[bt] + profile.gameSamples * 6 ? { type: 'hand', game: bh } : { type: 'take' };
}

function decideDiscard(view, seat, profile, random) {
    const hand12 = view.hand;
    if (profile.random) {
        const cards = [...hand12].sort(() => random() - 0.5).slice(0, 2);
        return { type: 'discard', cards, game: randomGame(random) };
    }
    const mine = toIdx(hand12);
    const unseen = DECK.map((_, i) => i).filter(i => !mine.includes(i));
    const others = [1, 2].map(k => (seat + k) % PLAYERS);
    const leader = (view.dealer + 1) % PLAYERS;
    const rnd = createRandom(hashString(`discard|${view.dealer}|${seat}|${hand12.join('')}|${view.bidValue}`));
    const total = Object.fromEntries(GAME_TYPES.map(g => [g, 0]));
    const discards = Object.fromEntries(GAME_TYPES.map(g => [g, chooseDiscard(hand12, g)]));
    for (let s = 0; s < profile.gameSamples; s++) {
        const deal = determinize({ unseen, slots: others.map(o => ({ seat: o, count: 10 })), skatCount: 0, voids: {}, tab: tableOf('G'), random: rnd });
        for (const game of GAME_TYPES) {
            const discard = discards[game];
            total[game] += simulateDeclared({
                game, seat, leader, hand10: hand12.filter(c => !discard.includes(c)), discarded: discard, others: deal.hands,
                skatPts: sumPoints(discard), bid: view.bidValue, spitzenCards: hand12, isHand: false
            }).delta;
        }
    }
    const game = GAME_TYPES.reduce((a, g) => (total[g] > total[a] ? g : a), GAME_TYPES[0]);
    return { type: 'discard', cards: discards[game], game };
}

// ---- プレイ ----

// ビューから、模擬の入口になる状態と、見えない札の配り方を作る
function playContext(view, seat) {
    const game = view.gameType;
    const tab = tableOf(game);
    const declarer = view.declarer;
    const plays = view.plays.map(p => ({ seat: p.seat, card: IDX[p.card] }));
    const trick = view.trick.map(t => ({ seat: t.seat, card: IDX[t.card] }));
    // 空きスート：先に出されたスートに従わなかった席
    const voids = {};
    for (let i = 0; i + 1 < plays.length; i += PLAYERS) {
        const lead = tab.eff[plays[i].card];
        for (const p of plays.slice(i + 1, i + PLAYERS)) {
            if (tab.eff[p.card] !== lead) (voids[p.seat] ??= []).includes(lead) || voids[p.seat].push(lead);
        }
    }
    const known = seat === declarer && !view.isHand ? toIdx(view.discarded) : [];
    const myHand = toIdx(view.hand);
    const gone = new Set([...myHand, ...plays.map(p => p.card), ...known]);
    const unseen = DECK.map((_, i) => i).filter(i => !gone.has(i));
    const others = [0, 1, 2].filter(s => s !== seat);
    const counts = others.map(s => view.players[s].count);
    const skatCount = Math.max(0, unseen.length - counts[0] - counts[1]);
    return { game, tab, declarer, plays, trick, voids, known, myHand, unseen, others, counts, skatCount };
}

function decidePlay(view, seat, profile, random) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    if (profile.random || random() < profile.blunder) return legal[Math.floor(random() * legal.length)];
    const ctx = playContext(view, seat);
    if (profile.playSamples > 0) return pimc(view, seat, ctx, profile, random);
    // 決まった打ち方：自分の手札と出た札だけで決める
    const hands = [[], [], []];
    hands[seat] = ctx.myHand;
    const st = makeState({
        game: ctx.game, declarer: ctx.declarer, hands, leader: seat, trick: ctx.trick, played: ctx.plays.map(p => p.card), skatKnown: ctx.known
    });
    return DECK[pickCard(st, seat, toIdx(legal))];
}

// 取れないトリックでも強い札を出してしまう席（公開の出し方からの見立て。回数が少ないうちは、そう見なさない）
// 自分の席は見立てない（ヒントでも、このあとはよい打ち方をする前提で読む）。ヌルは強い札の意味が逆なので使わない
const EAGER = { chances: 6, rate: 0.8 };
function eagerSeats(view, seat) {
    if (view.gameType === 'N') return view.habits.map(() => false);
    const habits = view.habits.map(h => ({ ...h }));
    tallyWaste(habits, view.plays, view.declarer, view.gameType);
    return habits.map((h, i) => i !== seat && h.chances >= EAGER.chances && h.wastes >= h.chances * EAGER.rate);
}

// 強い札を惜しまない席は、出した札より強い同じスートの札を持っていないと見る（席ごと・スートごとの強さの上限）
function capsOf(ctx, eager) {
    const caps = {};
    for (const { seat, card } of ctx.plays) {
        if (!eager[seat]) continue;
        const e = ctx.tab.eff[card];
        caps[seat] ??= {};
        caps[seat][e] = Math.min(caps[seat][e] ?? Infinity, ctx.tab.str[card]);
    }
    return caps;
}

// 見えない札を配り直して、候補の札ごとに最後まで模擬し、平均の一番よかった札を選ぶ
function pimc(view, seat, ctx, profile, random) {
    const legal = toIdx(view.legal);
    const remaining = ctx.myHand.length + ctx.counts[0] + ctx.counts[1];
    // 読みの打ち切りは、模擬する手の数（時間ではない）：候補 × 残りの札 × 組数が budget に収まるように組数を決める
    const samples = Math.max(4, Math.min(profile.playSamples, Math.floor(profile.budget / (legal.length * remaining))));
    const decl = view.players[ctx.declarer];
    const total = legal.map(() => 0);
    const eager = eagerSeats(view, seat);
    const caps = capsOf(ctx, eager);
    for (let s = 0; s < samples; s++) {
        const deal = determinize({
            unseen: ctx.unseen, slots: ctx.others.map((o, i) => ({ seat: o, count: ctx.counts[i] })),
            skatCount: ctx.skatCount, voids: ctx.voids, caps, tab: ctx.tab, random
        });
        const hands = [[], [], []];
        hands[seat] = ctx.myHand;
        ctx.others.forEach(o => { hands[o] = deal.hands[o]; });
        const skatPts = ctx.known.length > 0 ? sumIdx(ctx.known) : sumIdx(deal.skat);
        const base = makeState({
            game: ctx.game, declarer: ctx.declarer, hands, leader: seat, trick: ctx.trick, played: ctx.plays.map(p => p.card),
            declPts: decl.points, declWins: decl.wins, skatPts, skatKnown: ctx.known
        });
        base.eager = eager;
        legal.forEach((card, i) => {
            const st = cloneState(base);
            stepCard(st, seat, card);
            if (!st.over) rollout(st);
            total[i] += utilityFor(st, seat);
        });
    }
    let best = 0;
    total.forEach((v, i) => { if (v > total[best]) best = i; });
    return DECK[legal[best]];
}

// ヒント：人が操作する番に、CPU（誤りのない最も強い設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}


