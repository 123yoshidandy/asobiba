import Game, { DECK, RING_SIZE } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4) => new Game(players(count), { seed });

// 輪（ring：{ 場所: 札 } だけを残す）・手元・場・手番を決める
export function setup(game, { ring = {}, hands = [], table = [], turn = 0 }) {
    game.ring = Array.from({ length: RING_SIZE }, (_, i) => ring[i] ?? null);
    game.players.forEach((p, seat) => { p.hand = [...(hands[seat] ?? [])]; });
    game.table = [...table];
    game.phase = 'play';
    game.turn = turn;
}

// 全部の札の数（輪・場・手元）
export const allCards = (game) => [...game.ring.filter(c => c !== null), ...game.table, ...game.players.flatMap(p => p.hand)];
export const isWholeDeck = (game) => {
    const cards = allCards(game);
    return cards.length === DECK.length && new Set(cards).size === DECK.length;
};

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, ring: game.ring, table: game.table, winners: game.winners,
    takes: game.takes, logs: game.logs, events: game.events, commands: game.commands
});
