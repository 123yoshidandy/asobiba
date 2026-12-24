/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（自分の手札と、みんなに見えている札）だけを見て決める。乱数はビューから作る
 *
 * 強さ
 * - やさしい：手札からでたらめに出す
 * - ふつう：場を見た簡単な決まりで出し、ときどき迷う
 * - つよい：見えない札の配り方を何通りも想定し、最後まで打ってみて一番よい札を出す（回数で打ち切る）。
 *   2人で山札がなくなったら、相手の手札が分かるので、最後まで読み切る
 */

import { createRandom, shuffle } from './random.js';
import { deckFor, suitOf, strengthOf, pointsOf, beats, winningPlay, teamOf } from './game.js';
import { createGameView } from './game-view.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
const SAMPLES = 260;
const NORMAL_SLIP = 0.15;
const WIN_BONUS = 60;

const cpuRandom = (view) => {
    let seed = 0x811c9dc5;
    const text = `${view.you}|${view.ply}|${view.hand}|${view.gone}|${view.trick.map(p => p.card)}|${view.trumpCard}`;
    for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ text.charCodeAt(i), 0x01000193);
    return createRandom(seed >>> 0);
};

// 手放したくない度合い。点と切り札ほど大きい
const cost = (card, trump) => pointsOf(card) * 2 + (suitOf(card) === trump ? 9 + strengthOf(card) : strengthOf(card) * 0.3);
const cheapest = (cards, trump) => cards.reduce((a, b) => (cost(b, trump) < cost(a, trump) ? b : a));

// 決まりで1枚選ぶ。想定した局面を打つときにも使う
export function policy(hand, trick, trump, seat, count) {
    if (trick.length === 0) return cheapest(hand, trump);
    const best = winningPlay(trick, trump);
    const onTable = trick.reduce((s, p) => s + pointsOf(p.card), 0);
    const last = trick.length === count - 1;
    const partnerWins = count === 4 && teamOf(best.seat, count) === teamOf(seat, count);
    if (partnerWins && (last || suitOf(best.card) === trump || strengthOf(best.card) >= 8)) {
        const gifts = hand.filter(c => suitOf(c) !== trump && pointsOf(c) > 0);
        if (gifts.length) return gifts.reduce((a, b) => (pointsOf(b) > pointsOf(a) ? b : a));
        return cheapest(hand, trump);
    }
    const winners = hand.filter(c => beats(c, best.card, trump));
    const plain = winners.filter(c => suitOf(c) !== trump);
    // 切り札でない札で勝てるなら、点の一番大きい札で取る
    if (plain.length) {
        const take = plain.reduce((a, b) => (pointsOf(b) > pointsOf(a) ? b : a));
        if (pointsOf(take) > 0 || onTable > 0) return take;
    }
    if (winners.length) {
        const low = cheapest(winners, trump);
        if (onTable >= 10 || (onTable >= 3 && pointsOf(low) === 0)) return low;
    }
    return cheapest(hand, trump);
}

// 見えていない札
export function unseenCards(view) {
    const known = new Set([...view.hand, ...view.gone, ...view.trick.map(p => p.card)]);
    if (view.trumpInDeck) known.add(view.trumpCard);
    return deckFor(view.players.length).filter(c => !known.has(c));
}

// 想定した局面（手札と山札が全部決まっている）
const dealWorld = (view, unseen, random) => {
    const cards = shuffle([...unseen], random);
    const hands = view.players.map((p, i) => (i === view.you ? [...view.hand] : []));
    // 切り札の札を最後に引いた人は、みんなが知っている
    view.players.forEach((p, i) => {
        if (i !== view.you) hands[i] = cards.splice(0, p.count);
    });
    const deck = view.trumpInDeck ? [...cards.slice(0, view.deckCount - 1), view.trumpCard] : [];
    return { hands, deck, trick: view.trick.map(p => ({ ...p })), turn: view.turn, points: view.players.map(p => p.points) };
};

const copyWorld = (w) => ({ hands: w.hands.map(h => [...h]), deck: [...w.deck], trick: w.trick.map(p => ({ ...p })), turn: w.turn, points: [...w.points] });

// 1枚出して、場がそろえばトリックを終える
const step = (w, card, trump) => {
    const count = w.hands.length;
    w.hands[w.turn].splice(w.hands[w.turn].indexOf(card), 1);
    w.trick.push({ seat: w.turn, card });
    if (w.trick.length < count) {
        w.turn = (w.turn + 1) % count;
        return;
    }
    const { seat } = winningPlay(w.trick, trump);
    w.points[seat] += w.trick.reduce((s, p) => s + pointsOf(p.card), 0);
    w.trick = [];
    for (let i = 0; i < count && w.deck.length; i++) w.hands[(seat + i) % count].push(w.deck.shift());
    w.turn = seat;
};

// seat の側から見た、終わりの点の差と勝ち負け
const valueFor = (points, seat) => {
    const count = points.length;
    const totals = Array(count === 4 ? 2 : count).fill(0);
    points.forEach((p, i) => { totals[teamOf(i, count)] += p; });
    const mine = totals[teamOf(seat, count)];
    const diff = mine - Math.max(...totals.filter((_, i) => i !== teamOf(seat, count)));
    return diff + (diff > 0 ? WIN_BONUS : diff < 0 ? -WIN_BONUS : 0);
};

const playOut = (w, trump, seat) => {
    while (w.hands[w.turn].length) step(w, policy(w.hands[w.turn], w.trick, trump, w.turn, w.hands.length), trump);
    return valueFor(w.points, seat);
};

// 2人で山札がないとき：最後まで読み切る
const solve = (w, trump, seat) => {
    const hand = w.hands[w.turn];
    if (!hand.length) return valueFor(w.points, seat);
    const values = hand.map((card) => {
        const next = copyWorld(w);
        step(next, card, trump);
        return solve(next, trump, seat);
    });
    return w.turn === seat ? Math.max(...values) : Math.min(...values);
};

export function search(view, random, samples = SAMPLES) {
    const { hand, trump, you } = view;
    const unseen = unseenCards(view);
    const exact = view.players.length === 2 && !view.trumpInDeck;
    const totals = hand.map(() => 0);
    const rounds = exact ? 1 : samples;
    for (let n = 0; n < rounds; n++) {
        const world = dealWorld(view, unseen, random);
        hand.forEach((card, i) => {
            const next = copyWorld(world);
            step(next, card, trump);
            totals[i] += exact ? solve(next, trump, you) : playOut(next, trump, you);
        });
    }
    // 同じくらいなら、手放してよい札を出す
    let best = 0;
    for (let i = 1; i < hand.length; i++) {
        const gap = (totals[i] - totals[best]) / rounds;
        if (gap > 0.01 || (gap > -0.01 && cost(hand[i], trump) < cost(hand[best], trump))) best = i;
    }
    return hand[best];
}

export function decide(view, level = 'normal') {
    level = normalizeLevel(level);
    if (view.phase !== 'play' || view.you === null || view.turn !== view.you || !view.hand.length) return null;
    const random = cpuRandom(view);
    const anyCard = () => view.hand[Math.floor(random() * view.hand.length)];
    let card;
    if (view.hand.length === 1) card = view.hand[0];
    else if (level === 'easy') card = anyCard();
    else if (level === 'normal') card = random() < NORMAL_SLIP ? anyCard() : policy(view.hand, view.trick, view.trump, view.you, view.players.length);
    else card = search(view, random);
    return { type: 'play', card };
}

// ヒント：つよいと同じ読み。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.turn !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

export function runCpuStep(game, seat = cpuActors(game)[0], level = game.options.cpuLevel) {
    if (seat === undefined || game.isOver() || game.turn !== seat) return false;
    const command = decide(createGameView(game, seat), level);
    return Boolean(command) && game.applyCommand(seat, command);
}
