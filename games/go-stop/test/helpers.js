import Game from '../public/js/game.js';
import { idByTag, sortCards } from '../public/js/cards.js';

export const players = (cpu = false) => [{ name: 'P1', isCPU: cpu }, { name: 'P2', isCPU: cpu }];
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 札を月と何枚目かで指す（例：c(1, 0) は松に鶴）
export const c = (month, i) => (month - 1) * 4 + i;

// 出す段階にして、手札・場・山・取った札などを決める（親は席0）
export function setup(game, { hands, field, stock, captured, turn = 0, go, baseline, stacks } = {}) {
    game.phase = 'play';
    game.pending = null;
    game.turn = turn;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    if (field) game.field = [...field];
    if (stock) game.stock = [...stock];
    if (captured) captured.forEach((cards, seat) => { game.players[seat].captured = [...cards]; });
    if (go) go.forEach((n, seat) => { game.players[seat].go = n; });
    if (baseline) game.baseline = [...baseline];
    if (stacks) game.stacks = { ...stacks };
}

export const play = (game, command) => {
    const seat = game.turn;
    if (!game.applyCommand(seat, command)) throw new Error(`${seat} ${JSON.stringify(command)}: ${game.lastError}`);
};

export const tagCard = (tag, i = 0) => idByTag(tag)[i];

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, dealer: game.dealer, field: game.field,
    stock: game.stock, pending: game.pending, baseline: game.baseline, stacks: game.stacks, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
