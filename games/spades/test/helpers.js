import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 出す段階にして、手札・手番・ビッド・取ったトリック・場のトリックなどを決める
export function setup(game, { hands, turn, trickNo = 2, broken = false, bids = [3, 3, 3, 3], tricks = [0, 0, 0, 0], trick = [], plays, scores, bags }) {
    game.phase = 'play';
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.players.forEach((p, seat) => { p.bid = bids[seat]; p.tricks = tricks[seat]; });
    game.turn = turn ?? game.turn ?? 0;
    game.trickNo = trickNo;
    game.broken = broken;
    game.trick = trick.map(t => ({ ...t }));
    game.plays = (plays ?? trick).map(t => ({ ...t }));
    if (scores) scores.forEach((s, team) => { game.teams[team].score = s; });
    if (bags) bags.forEach((b, team) => { game.teams[team].bags = b; });
}

// 手番の人に順に出させる
export function playCards(game, cards) {
    cards.forEach(card => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'play', card })) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

// 全員がビッドする（親の左隣から順に）
export function bidAll(game, bids) {
    bids.forEach(bid => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'bid', bid })) throw new Error(`${seat} ${bid}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, teams: game.teams, round: game.round, phase: game.phase, trick: game.trick, trickNo: game.trickNo,
    turn: game.turn, broken: game.broken, plays: game.plays, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
