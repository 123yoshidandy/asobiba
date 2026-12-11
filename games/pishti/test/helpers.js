import Game from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { count = 2, target } = {}) => new Game(players(count), { seed, target });

// 場・手札・手番などを決める（deck は山札の枚数だけ決める。中身は使わない札で埋める）
// pile：場の札（下から順。いちばん上が最後）、hidden：場の下の伏せた札の枚数
export function setup(game, { hands, pile = [], hidden = 0, turn = 0, deck = 0, lastCapturer = null, captured, played } = {}) {
    game.phase = 'play';
    hands?.forEach((hand, seat) => { game.players[seat].hand = [...hand]; });
    game.pile = [...pile];
    game.hidden = hidden;
    game.played = played ?? [...pile.slice(hidden)];
    game.turn = turn;
    game.deck = Array.from({ length: deck }, (_, i) => ['KD', 'KC', 'KS', 'KH', 'QD', 'QC', 'QS', 'QH', '9D', '9C', '9S', '9H'][i % 12]);
    game.lastCapturer = lastCapturer;
    captured?.forEach((cards, seat) => { game.players[seat].captured = [...cards]; game.players[seat].shown = [...cards]; });
}

export const play = (game, seat, card) => game.applyCommand(seat, { type: 'play', card });

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, pile: game.pile, hidden: game.hidden, deck: game.deck,
    played: game.played, lastCapturer: game.lastCapturer, history: game.history, winners: game.winners, logs: game.logs,
    events: game.events, commands: game.commands
});
