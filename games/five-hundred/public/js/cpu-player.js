/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・捨てた札はのぞかない）
 * - ゲームの乱数は使わない。迷いと読みには、種と手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：宣言は控えめで見立てがぶれ、出し方はほとんどでたらめ
 * - ふつう：手札の点数で宣言し、基本の出し方をする。ときどき迷う
 * - つよい：見えない札を何通りも配り直し、最後まで試して、宣言・捨てる3枚・出す札を選ぶ（回数で打ち切る）
 * ヒント（suggest）は、配り直す回数の少ない読み方（HINT。捨てる3枚は決まった選び方）
 */

import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { PLAYERS, HAND_SIZE, SUITS, JOKER, DECK, STRAINS, LEVEL_CHOICES, teamOf, partnerOf, canBid, bidValue, jokerLeadSuits, effSuit, winningPlay, handScore, TARGET } from './rules.js';
import { estimateTricks, misereDanger, chooseDiscard, basicPlay, contextOf, voidsOf, deal, playOut, biddingTrial } from './cpu-search.js';

export const PROFILES = {
    easy: { rule: 'easy', noise: 1.6, random: 0.85 },
    normal: { rule: 'normal', noise: 0.7, slip: 0.08 },
    // discardSamples：捨てる3枚の候補を比べるときの、配り直しの回数
    strong: { rule: 'strong', bidSamples: 24, playSamples: 100, discardSamples: 80 }
};
const HINT = { rule: 'strong', bidSamples: 24, playSamples: 20 };
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x6C8E9CF5) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ ((seat + 1) * 0x27D4EB2F), 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

const toCommand = (bid) => (!bid ? { type: 'pass' } : bid.kind === 'tricks' ? { type: 'bid', tricks: bid.tricks, suit: bid.suit } : { type: bid.kind });

// strain で言える、いちばん低い数の宣言
const lowestIn = (suit, high) => LEVEL_CHOICES.map(tricks => ({ kind: 'tricks', tricks, suit })).find(bid => canBid(bid, high)) ?? null;

function heuristicBid(view, random, profile) {
    const hand = view.hand;
    const high = view.contract;
    const partner = high?.seat === partnerOf(view.you);
    let best = null;
    for (const strain of STRAINS) {
        const bid = lowestIn(strain, high);
        if (!bid) continue;
        const margin = estimateTricks(hand, strain) + (random() - 0.5) * 2 * profile.noise - bid.tricks - (partner ? 1.2 : 0);
        if (margin >= 0 && (!best || margin > best.margin)) best = { bid, margin };
    }
    if (best) return toCommand(best.bid);
    const danger = misereDanger(hand);
    if (!partner && danger <= (profile.rule === 'easy' ? 0 : 1) && canBid({ kind: 'misere' }, high)) return toCommand({ kind: 'misere' });
    if (!partner && danger === 0 && canBid({ kind: 'open' }, high) && !hand.includes(JOKER)) return toCommand({ kind: 'open' });
    return toCommand(null);
}

function searchBid(view, random, profile) {
    const hand = view.hand;
    const high = view.contract;
    const seat = view.you;
    const partner = high?.seat === partnerOf(seat);
    const candidates = [];
    // 見込みの高い2つのスートだけを試す
    const strains = STRAINS.map(s => ({ s, e: estimateTricks(hand, s) })).sort((a, b) => b.e - a.e).slice(0, 2);
    for (const { s, e } of strains) {
        const bid = lowestIn(s, high);
        if (bid && e >= bid.tricks - 1.5) candidates.push(bid);
    }
    const danger = misereDanger(hand);
    if (danger <= 3 && canBid({ kind: 'misere' }, high)) candidates.push({ kind: 'misere' });
    if (danger <= 1 && canBid({ kind: 'open' }, high)) candidates.push({ kind: 'open' });
    let best = null;
    for (const bid of candidates) {
        const rate = biddingTrial(hand, { seat, ...bid }, random, profile.bidSamples);
        // 味方が落札しそうなときは、上回るだけの見込みがいる
        const need = partner ? 0.8 : bid.kind === 'tricks' ? 0.55 : 0.65;
        if (rate < need) continue;
        const gain = bidValue(bid) * (2 * rate - 1);
        if (!best || gain > best.gain) best = { bid, gain };
    }
    return toCommand(best?.bid ?? null);
}

// 自分の手札にも、出た札にも、捨てた札にもない札
function unseenOf(view) {
    const seen = new Set([...view.hand, ...view.discards, ...(view.openHand ?? []), ...view.trick.map(t => t.card), ...view.tricksDone.flatMap(t => t.plays.map(p => p.card))]);
    return DECK.filter(c => !seen.has(c));
}

function searchPlay(view, random, profile) {
    const { contract, you: seat } = view;
    const ctx = contextOf(contract, view.jokerSuit, view.ledSuits);
    const options = [];
    for (const card of view.legal) {
        const naming = view.trick.length === 0 && card === JOKER && !ctx.trump && !ctx.jokerSuit && jokerLeadSuits(ctx).length > 0;
        if (naming) jokerLeadSuits(ctx).forEach(suit => options.push({ card, suit }));
        else options.push({ card, suit: null });
    }
    if (options.length === 1) return options[0];
    const open = view.openHand && contract.seat !== seat ? contract.seat : null;
    const need = view.players.map((p, s) => (s === seat || s === open ? 0 : p.count));
    const unseen = unseenOf(view);
    const voids = voidsOf([...view.tricksDone.map(t => t.plays), view.trick], ctx);
    const taken = view.players.map(p => p.tricks);
    const team = teamOf(seat);
    const totals = options.map(() => 0);
    for (let i = 0; i < profile.playSamples; i++) {
        const world = deal(unseen, need, voids, ctx, random);
        if (!world) break;
        const hands = world.hands;
        hands[seat] = view.hand;
        if (open !== null) hands[open] = view.openHand;
        options.forEach((option, k) => {
            const after = hands.map((h, s) => (s === seat ? h.filter(c => c !== option.card) : h));
            totals[k] += valueAfter(view, ctx, after, option, taken, team);
        });
    }
    // 同じ点なら、基本の出し方を選ぶ
    const basic = basicPlay({ seat, hand: view.hand, trick: view.trick, ctx, contract, unseen });
    const bonus = (o) => (o.card === basic.card ? 0.5 : 0);
    let best = 0;
    options.forEach((o, k) => { if (totals[k] + bonus(o) > totals[best] + bonus(options[best])) best = k; });
    return options[best];
}

// option を出したあと、最後まで試した点の差（勝敗が決まる配りは重く見る）
function valueAfter(view, ctx, hands, option, taken, team) {
    const { contract, you: seat } = view;
    const play = { seat, card: option.card };
    const ledSuits = [...view.ledSuits];
    if (!view.trick.length) {
        play.led = option.suit ?? effSuit(option.card, ctx);
        if (play.led !== 'X' && !ledSuits.includes(play.led)) ledSuits.push(play.led);
    }
    const trick = [...view.trick, play];
    const out = ctx.misere ? partnerOf(contract.seat) : null;
    const state = { hands, trick, taken, ledSuits, turn: seat };
    let result;
    if (trick.length === (out === null ? PLAYERS : PLAYERS - 1)) {
        const winner = winningPlay(trick, ctx).seat;
        const next = taken.map((t, s) => (s === winner ? t + 1 : t));
        result = ctx.misere && winner === contract.seat || !hands.flat().length
            ? handScore(contract, next)
            : playOut({ ...state, trick: [], taken: next, turn: winner }, contract, view.jokerSuit);
    } else {
        let turn = seat;
        do turn = (turn + 1) % PLAYERS; while (turn === out);
        result = playOut({ ...state, turn }, contract, view.jokerSuit);
    }
    const scores = view.scores.map((s, i) => s + result.delta[i]);
    const declaring = teamOf(contract.seat);
    let value = result.delta[team] - result.delta[1 - team];
    if (result.made && scores[declaring] >= TARGET) value += declaring === team ? 1000 : -1000;
    if (!result.made && scores[declaring] <= -TARGET) value += declaring === team ? -1000 : 1000;
    return value;
}

export function decide(view, random, profile = PROFILES.normal) {
    if (view.phase === 'bid') return profile.rule === 'strong' ? searchBid(view, random, profile) : heuristicBid(view, random, profile);
    if (view.phase === 'kitty') {
        if (profile.rule === 'easy') {
            const rest = [...view.hand].filter(c => c !== JOKER);
            const cards = [0, 1, 2].map(() => rest.splice(Math.floor(random() * rest.length), 1)[0]);
            return { type: 'discard', cards, jokerSuit: null };
        }
        const chosen = profile.discardSamples ? searchDiscard(view, random, profile.discardSamples) : chooseDiscard(view.hand, view.contract);
        return { type: 'discard', ...chosen };
    }
    const ctx = contextOf(view.contract, view.jokerSuit, view.ledSuits);
    let choice;
    if (profile.rule === 'strong') choice = searchPlay(view, random, profile);
    else {
        const basic = () => basicPlay({ seat: view.you, hand: view.hand, trick: view.trick, ctx, contract: view.contract, unseen: unseenOf(view) });
        const careless = profile.rule === 'easy' ? profile.random : profile.slip;
        if (random() < careless) {
            const card = pick(view.legal, random);
            const naming = view.trick.length === 0 && card === JOKER && !ctx.trump && !ctx.jokerSuit && jokerLeadSuits(ctx).length > 0;
            choice = { card, suit: naming ? pick(jokerLeadSuits(ctx), random) : null };
        } else choice = basic();
    }
    return { type: 'play', card: choice.card, suit: choice.suit };
}

// ノートランプ・ミゼールでジョーカーを残すときは、いちばん多いスートに指定する（ミゼールだけ）
function jokerSuitFor(contract, kept) {
    if (contract.kind === 'tricks' || !kept.includes(JOKER)) return null;
    const count = (suit) => kept.filter(c => c !== JOKER && c[1] === suit).length;
    return [...SUITS].sort((a, b) => count(b) - count(a))[0];
}

// 決まった選び方で先に捨てる6枚から、3枚の組（20通り）を、ほかの人の手札を配り直して最後まで試して選ぶ
function searchDiscard(view, random, samples) {
    const { contract, hand, you: seat } = view;
    const pool = [];
    let rest = hand;
    while (pool.length < 6) {
        const next = chooseDiscard(rest, contract).cards[0];
        pool.push(next);
        rest = rest.filter(c => c !== next);
    }
    const options = [];
    for (let a = 0; a < pool.length; a++) {
        for (let b = a + 1; b < pool.length; b++) {
            for (let c = b + 1; c < pool.length; c++) {
                const cards = [pool[a], pool[b], pool[c]];
                const kept = hand.filter(card => !cards.includes(card));
                options.push({ cards, kept, jokerSuit: jokerSuitFor(contract, kept), total: 0 });
            }
        }
    }
    const unseen = DECK.filter(c => !hand.includes(c));
    const out = contract.kind === 'tricks' ? null : partnerOf(seat);
    const need = [0, 1, 2, 3].map(s => (s === seat ? 0 : HAND_SIZE));
    const voids = need.map(() => new Set());
    const team = teamOf(seat);
    for (let i = 0; i < samples; i++) {
        const { hands } = deal(unseen, need, voids, { trump: null, jokerSuit: null }, random);
        for (const option of options) {
            const world = hands.map((h, s) => (s === seat ? option.kept : s === out ? [] : h));
            const { delta } = playOut({ hands: world, trick: [], turn: seat, taken: [0, 0, 0, 0], ledSuits: [] }, contract, option.jokerSuit);
            option.total += delta[team] - delta[1 - team];
        }
    }
    // 同じ点なら、先の組（決まった選び方に近い組）を残す
    const best = options.reduce((a, b) => (b.total > a.total ? b : a));
    return { cards: best.cards, jokerSuit: best.jokerSuit };
}

// ---- 入口 ----

export function chooseCpuCommand(game, seat, profile) {
    const chosen = profile ?? PROFILES[normalizeLevel(game.players[seat].cpuLevel)];
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), chosen);
}

// 断られたときの代わりの手
function fallback(game, seat) {
    if (game.phase === 'bid') return { type: 'pass' };
    if (game.phase === 'kitty') return { type: 'discard', cards: game.players[seat].hand.slice(-3), jokerSuit: null };
    const card = game.legalFor(seat)[0];
    return { type: 'play', card, suit: null };
}

export function runCpuStep(game, seat = cpuActors(game)[0], profile) {
    if (game.isOver() || seat === undefined || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    return Boolean((command && game.applyCommand(seat, command)) || game.applyCommand(seat, fallback(game, seat)));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, HINT);
}
