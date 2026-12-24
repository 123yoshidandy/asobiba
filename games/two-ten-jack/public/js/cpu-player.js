/**
 * CPU とヒント。その席のビューだけから決める（相手の手札と山札の並びは見ない）
 */

import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { createRandom, hashSeed, shuffle } from './random.js';
import { createGameView } from './game-view.js';
import { DECK, SPEC, TRUMP, rankOf, pointsOf, legalCards, winnerIndex, leadSuit } from './game.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();

// つよい：見えない札を配り直して、局の終わりまで打ち進める回数（手ごと）
export const SAMPLES = 40;

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

const commandsOf = (hand, trick) => legalCards(hand, trick).flatMap(card => (card === SPEC && !trick.length
    ? [{ type: 'play', card, suit: 'S' }, { type: 'play', card, suit: TRUMP }]
    : [{ type: 'play', card }]));

// 強さの目安（切り札と大きい数ほど強い）
const power = (card) => (card === SPEC ? 100 : rankOf(card) + (card[0] === TRUMP ? 20 : 0));

// ふつうの打ち方。取りたい点なら安い勝ち札で取り、いらない点は相手に取らせる
export function plainChoice(hand, trick) {
    const list = commandsOf(hand, trick);
    const low = (items, key) => items.reduce((a, b) => (key(b) < key(a) ? b : a));
    if (!trick.length) return low(list, c => power(c.card) + Math.abs(pointsOf(c.card)) * 6 + (c.suit ? 1 : 0));
    const seat = trick[0].seat;
    const judged = list.map(command => {
        const plays = [...trick, { seat: 1 - seat, card: command.card }];
        const wins = winnerIndex(plays) === 1;
        const value = pointsOf(trick[0].card) + pointsOf(command.card);
        return { command, wins, net: wins ? value : -value };
    });
    const best = Math.max(...judged.map(j => j.net));
    return low(judged.filter(j => j.net === best), j => power(j.command.card) + (j.wins ? 0 : -0.1)).command;
}

// 打ち進めるための軽い状態
function playOut(state, me) {
    while (state.hands[0].length || state.hands[1].length || state.trick.length) {
        const seat = state.turn;
        applyTo(state, seat, plainChoice(state.hands[seat], state.trick));
    }
    return state.points[me] - state.points[1 - me];
}

function applyTo(state, seat, { card, suit }) {
    state.hands[seat] = state.hands[seat].filter(c => c !== card);
    state.trick = [...state.trick, suit ? { seat, card, suit } : { seat, card }];
    if (state.trick.length < 2) {
        state.turn = 1 - seat;
        return;
    }
    const winner = state.trick[winnerIndex(state.trick)].seat;
    state.points[winner] += pointsOf(state.trick[0].card) + pointsOf(state.trick[1].card);
    state.trick = [];
    state.turn = winner;
    if (state.stock.length) {
        state.hands[winner] = [...state.hands[winner], state.stock[0]];
        state.hands[1 - winner] = [...state.hands[1 - winner], state.stock[1]];
        state.stock = state.stock.slice(2);
    }
}

function searchChoice(view, random) {
    const me = view.you;
    const list = commandsOf(view.hand, view.trick);
    if (list.length === 1) return list[0];
    const seen = new Set([...view.hand, ...view.played]);
    const unseen = DECK.filter(c => !seen.has(c));
    const count = view.players[1 - me].count;
    const totals = list.map(() => 0);
    for (let n = 0; n < SAMPLES; n++) {
        const cards = shuffle([...unseen], random);
        const hands = [];
        hands[me] = [...view.hand];
        hands[1 - me] = cards.slice(0, count);
        const stock = cards.slice(count, count + view.stock);
        list.forEach((command, i) => {
            const state = { hands: [...hands], stock, trick: view.trick, turn: me, points: [...view.dealPoints] };
            applyTo(state, me, command);
            totals[i] += playOut(state, me);
        });
    }
    let best = 0;
    totals.forEach((v, i) => { if (v > totals[best]) best = i; });
    return list[best];
}

export function decide(view, level, random) {
    const list = commandsOf(view.hand, view.trick);
    const anyOf = () => list[Math.floor(random() * list.length)];
    if (level === 'easy') return anyOf();
    if (level === 'normal') return random() < 0.2 ? anyOf() : plainChoice(view.hand, view.trick);
    return searchChoice(view, random);
}

const cpuRandom = (game, seat) => createRandom(hashSeed(`${game.options.seed}:${seat}:${game.commands.length}`));

export function chooseCpuCommand(game, seat, level) {
    return decide(createGameView(game, seat), normalizeLevel(level), cpuRandom(game, seat));
}

export function runCpuStep(game, seat, level) {
    if (game.applyCommand(seat, chooseCpuCommand(game, seat, level))) return true;
    const view = createGameView(game, seat);
    return commandsOf(view.hand, view.trick).some(command => game.applyCommand(seat, command));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, 'strong');
}
