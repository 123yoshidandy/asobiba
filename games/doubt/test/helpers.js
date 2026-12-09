import Game from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4, joker = 'on') => new Game(players(count), { seed, joker });

// 手札・手番・数字を決める（出した札や場は空にする）
export function setup(game, { hands, turn = 0, rank = 0 }) {
    hands.forEach((hand, seat) => { game.players[seat].hand = [...hand]; });
    game.pile = [];
    game.claims = [];
    game.pending = null;
    game.answers = [];
    game.exposed = game.players.map(() => []);
    game.phase = 'play';
    game.turn = turn;
    game.rank = rank;
}

// 手番の人が、手札の cards（札の名前）を出す。ほかの人の返事はそのあと
export const playCards = (game, cards, at = null) => {
    const hand = game.players[game.turn].hand;
    const used = new Set();
    const indices = cards.map(card => {
        const i = hand.findIndex((c, k) => c === card && !used.has(k));
        used.add(i);
        return i;
    });
    return game.applyCommand(game.turn, { type: 'play', indices, at });
};
export const doubt = (game, seat) => game.applyCommand(seat, { type: 'doubt' });
export const pass = (game, seat) => game.applyCommand(seat, { type: 'pass' });
// 手番の人以外の全員が「しない」
export const passAll = (game) => game.undecided().forEach(seat => pass(game, seat));

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, rank: game.rank, pile: game.pile, claims: game.claims,
    pending: game.pending, answers: game.answers, endsAt: game.challengeEndsAt, winner: game.winner, shown: game.shown,
    exposed: game.exposed, plays: game.plays, logs: game.logs, events: game.events, commands: game.commands
});
