import Game from '../public/js/game.js';
import { applyMove } from '../public/js/match.js';
import { codeOf } from '../public/js/cards.js';

export const players = (cpu = false) => ['P1', 'P2'].map(name => ({ name, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });
export const snapshot = (game) => JSON.stringify({ ...game, random: undefined });

// K：烏野、N：音駒の札の番号（K(1) は日向）
export const K = (n) => codeOf(`HV-D01-${String(n).padStart(3, '0')}`);
export const N = (n) => codeOf(`HV-D02-${String(n).padStart(3, '0')}`);

// 引き直しを終えて、サーブする人の登場を待つ試合。席0がサーブ
export function ready({ hands = [[], []], decks = ['karasuno', 'nekoma'] } = {}) {
    let seed = 1;
    while (makeGame(seed, { deckA: decks[0], deckB: decks[1] }).match.first !== 0) seed++;
    const { match } = makeGame(seed, { deckA: decks[0], deckB: decks[1] });
    applyMove(match, { type: 'mulligan', cards: [] });
    applyMove(match, { type: 'mulligan', cards: [] });
    hands.forEach((hand, i) => { if (hand.length) match.sides[i].hand = [...hand]; });
    return match;
}

// 席1が、OP value のアタックを受ける所から始める。draw は、レシーブを選んだときに引く札
export function facing(value, { hand, court = {}, from = 'attack', draw = N(12), decks } = {}) {
    const m = ready({ hands: [[], hand], decks });
    Object.assign(m, { turn: 1, op: { value, from }, phase: 'start', wait: 'mode' });
    Object.entries(court).forEach(([area, cards]) => { m.sides[1].court[area] = [...cards]; });
    m.sides[1].deck.unshift(draw);
    return m;
}
