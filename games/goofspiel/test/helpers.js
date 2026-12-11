import Game from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 2, cpu = false) => new Game(players(count, cpu), { seed });

// 賞品の並び（先頭から順にめくる）を決める。足りない分は、残りの値を後ろに足す
export function prizes(game, order) {
    const rest = game.prizes.filter(v => !order.includes(v));
    game.prizes = [...order, ...rest];
}

export const bid = (game, seat, card) => game.applyCommand(seat, { type: 'bid', card });
// 全員がそろって出す（cards は席の順）
export const round = (game, cards) => cards.map((card, seat) => bid(game, seat, card));

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, round: game.round, pot: game.pot, carried: game.carried,
    history: game.history, winners: game.winners, logs: game.logs, commands: game.commands
});
