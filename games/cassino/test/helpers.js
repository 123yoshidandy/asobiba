import Game from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { count = 2, target } = {}) => new Game(players(count), { seed, target });

// 場・手札・手番などを決める（deck は山札の枚数だけ決める。中身は使わない札で埋める）
export function setup(game, { hands, table = [], builds = [], turn = 0, deck = 0, lastCapturer = null, captured } = {}) {
    game.phase = 'play';
    hands?.forEach((hand, seat) => { game.players[seat].hand = [...hand]; });
    game.table = [...table];
    game.builds = builds.map(b => ({ ...b, cards: [...b.cards] }));
    game.turn = turn;
    game.deck = Array.from({ length: deck }, (_, i) => ['KD', 'KC', 'KS', 'KH', 'QD', 'QC', 'QS', 'QH', 'JD', 'JC', 'JS', 'JH'][i % 12]);
    game.lastCapturer = lastCapturer;
    captured?.forEach((cards, seat) => { game.players[seat].captured = [...cards]; });
}

export const capture = (game, seat, card, take = []) => game.applyCommand(seat, { type: 'play', card, action: 'capture', take });
export const build = (game, seat, card, take = []) => game.applyCommand(seat, { type: 'play', card, action: 'build', take });
export const trail = (game, seat, card) => game.applyCommand(seat, { type: 'play', card, action: 'trail', take: [] });

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, table: game.table, builds: game.builds, deck: game.deck,
    gone: game.gone, lastCapturer: game.lastCapturer, history: game.history, winners: game.winners, logs: game.logs,
    events: game.events, commands: game.commands
});
