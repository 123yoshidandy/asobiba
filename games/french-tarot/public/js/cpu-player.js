/**
 * CPU の競り・伏せる札・出し方
 * どれも、その席から見える情報だけを使う（ほかの人の手札・伏せた札は読まない）
 * 迷いの乱数は、種と操作の数と席から作る。読みの打ち切りは、試す回数で決める
 */

import { createRandom } from './random.js';
import { DECK, BIDS, EXCUSE, CHIEN_SIZE, isTrump, isKing, isBout, suitOf, rankIndex, legalCards, discardable } from './rules.js';
import { handStrength, chooseDiscard, basicPlay, stateFrom, playCard, playOut, simulateBid, knownVoids, deal } from './cpu-search.js';
import { CPU_LEVELS, CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';

export const LEVELS = Object.fromEntries(CPU_LEVELS.map(id => [id, CPU_LEVEL_LABELS[id]]));
export const normalizeLevel = createNormalizeLevel();

const BID_SAMPLES = 24;
const PLAY_SAMPLES = 20;
// 手札の見積もりがこれ以上なら、その宣言をする
const BID_STRENGTH = { 4: { petite: 39, garde: 46, sans: 55, contre: 63 }, 3: { petite: 41, garde: 47, sans: 55, contre: 63 } };
// つよい：試した成功の割合がこれ以上なら、その宣言をする
const BID_MADE = { petite: 0.5, garde: 0.65, sans: 0.75, contre: 0.85 };

const rngFor = (game, seat) => createRandom((game.options.seed ^ (game.commands.length * 2654435761) ^ ((seat + 1) * 40503)) >>> 0);

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function higher(game, bid) {
    return !game.contract || BIDS.indexOf(bid) > BIDS.indexOf(game.contract.bid);
}

function chooseBid(game, seat, level, rand) {
    const hand = game.players[seat].hand;
    const players = game.players.length;
    let bid = null;
    if (level === 'strong') {
        const strength = handStrength(hand, players);
        if (strength >= BID_STRENGTH[players].petite - 9) {
            for (const name of BIDS) {
                if (!higher(game, name)) continue;
                if (name === 'sans' && strength < BID_STRENGTH[players].garde) break;
                const result = simulateBid({ seat, hand, players, dealer: game.dealer, bid: name }, BID_SAMPLES, rand);
                if (result.made >= BID_MADE[name]) bid = name;
                else if (name !== 'petite') break;
            }
        }
    } else {
        const strength = handStrength(hand, players) + (level === 'easy' ? rand() * 14 - 12 : rand() * 6 - 3);
        for (const name of level === 'easy' ? ['petite'] : BIDS) {
            if (strength >= BID_STRENGTH[players][name] && higher(game, name)) bid = name;
        }
    }
    return bid ? { type: 'bid', bid } : { type: 'pass' };
}

function discardCommand(game, seat, level, rand) {
    const hand = game.players[seat].hand;
    if (level !== 'easy') return { type: 'discard', cards: chooseDiscard(hand), chelem: false };
    const rule = discardable(hand);
    const pool = rule.cards.filter(c => !rule.forced.includes(c));
    const cards = [...rule.forced];
    while (cards.length < CHIEN_SIZE) cards.push(...pool.splice(Math.floor(rand() * pool.length), 1));
    return { type: 'discard', cards, chelem: false };
}

// その席から見えるもので、読みの準備をする
function viewInfo(game, seat) {
    const taker = game.contract.seat;
    const bid = game.contract.bid;
    const players = game.players.length;
    const hand = game.players[seat].hand;
    const tricks = game.tricksDone.map(t => t.plays);
    const played = new Set([...tricks.flat(), ...game.trick].map(p => p.card));
    const takesChien = bid === 'petite' || bid === 'garde';
    const myDiscards = takesChien && seat === taker ? game.discards : [];
    const shown = takesChien ? game.discards.filter(isTrump) : [];
    // 持ち主の分かる札：見せられたポワニエと、宣言した人が場から取った王と1・21・愚者
    const fixed = new Map();
    for (const p of game.poignees) if (p.seat !== seat) p.cards.filter(c => !played.has(c)).forEach(c => fixed.set(c, p.seat));
    if (takesChien && seat !== taker) {
        game.added.filter(c => !played.has(c) && !shown.includes(c) && (isKing(c) || isBout(c) || isTrump(c))).forEach(c => fixed.set(c, taker));
    }
    const gone = new Set([...hand, ...played, ...myDiscards, ...(seat === taker ? [] : shown), ...fixed.keys()]);
    const { voids, cap } = knownVoids([...tricks, game.trick], players);
    const hiddenSize = !takesChien ? CHIEN_SIZE : seat === taker ? 0 : CHIEN_SIZE - shown.length;
    return {
        seat, taker, bid, players, hand, takesChien, myDiscards, shown,
        counts: game.players.map(p => p.hand.length),
        unseen: DECK.filter(c => !gone.has(c)),
        voids, cap, fixed, hiddenSize,
        hiddenOk: takesChien ? (c) => !isTrump(c) && !isKing(c) && c !== EXCUSE : () => true
    };
}

// 出す札の候補：同じスートで隣り合う低い札は、1つにまとめる
function candidates(legal) {
    const sorted = [...legal].sort((a, b) => (suitOf(a) < suitOf(b) ? -1 : suitOf(a) > suitOf(b) ? 1 : rankIndex(a) - rankIndex(b)));
    return sorted.filter((card, i) => {
        const prev = sorted[i - 1];
        const low = (c) => !isBout(c) && (isTrump(c) || rankIndex(c) <= 10);
        return !(prev && low(prev) && low(card) && suitOf(prev) === suitOf(card) && rankIndex(card) - rankIndex(prev) === 1);
    });
}

function strongPlay(game, seat, rand) {
    const legal = legalCards(game.players[seat].hand, game.trick);
    if (legal.length === 1) return legal[0];
    const info = viewInfo(game, seat);
    const list = candidates(legal);
    const tricks = game.tricksDone.map(t => ({ plays: t.plays, winner: t.winner }));
    const base = (hands) => stateFrom({ n: info.players, taker: info.taker, hands, trick: game.trick, tricks });
    const usual = basicPlay(base(game.players.map((p, s) => (s === seat ? [...p.hand] : []))), seat);
    const totals = new Array(list.length).fill(0);
    for (let i = 0; i < PLAY_SAMPLES; i++) {
        const world = deal(info, rand);
        const extra = info.bid === 'contre' ? [] : info.bid === 'sans' ? world.hidden : seat === info.taker ? info.myDiscards : [...info.shown, ...world.hidden];
        list.forEach((card, j) => {
            const state = base(world.hands.map(h => [...h]));
            const turn = playCard(state, seat, card);
            const { score } = playOut(state, turn, info.bid, extra);
            totals[j] += seat === info.taker ? score : -score;
        });
    }
    let best = 0;
    const value = (j) => totals[j] + (list[j] === usual ? PLAY_SAMPLES * 0.6 : 0);
    for (let j = 1; j < list.length; j++) if (value(j) > value(best)) best = j;
    return list[best];
}

function playCommand(game, seat, level, rand) {
    const player = game.players[seat];
    if (level !== 'easy' && game.canPoignee(seat) && seat === game.contract.seat) return { type: 'poignee' };
    const legal = legalCards(player.hand, game.trick);
    if (level === 'easy' && rand() < 0.75) return { type: 'play', card: legal[Math.floor(rand() * legal.length)] };
    if (level === 'strong') return { type: 'play', card: strongPlay(game, seat, rand) };
    const state = stateFrom({
        n: game.players.length, taker: game.contract.seat,
        hands: game.players.map((p, s) => (s === seat ? [...p.hand] : [])),
        trick: game.trick, tricks: game.tricksDone.map(t => ({ plays: t.plays, winner: t.winner }))
    });
    return { type: 'play', card: basicPlay(state, seat) };
}

export function chooseCommand(game, seat, level) {
    const rand = rngFor(game, seat);
    if (game.phase === 'bid') return chooseBid(game, seat, level, rand);
    if (game.phase === 'discard') return discardCommand(game, seat, level, rand);
    return playCommand(game, seat, level, rand);
}

export function runCpuStep(game) {
    const [seat] = cpuActors(game);
    if (seat === undefined) return false;
    const level = normalizeLevel(game.players[seat].cpuLevel);
    if (game.applyCommand(seat, chooseCommand(game, seat, level))) return true;
    if (game.phase === 'bid') return game.applyCommand(seat, { type: 'pass' });
    if (game.phase === 'discard') return game.applyCommand(seat, { type: 'discard', cards: chooseDiscard(game.players[seat].hand), chelem: false });
    return game.legalFor(seat).some(card => game.applyCommand(seat, { type: 'play', card }));
}

export function suggest(game, seat) {
    if (game.phase === 'end' || game.turn !== seat) return null;
    return chooseCommand(game, seat, 'strong');
}
