import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 出す段階にして、切り札・手札・手番などを決める
export function setup(game, { trump = 'H', maker = 0, alone = false, hands, turn, trickNo = 1, teamTricks = [0, 0], scores }) {
    game.phase = 'play';
    game.trump = trump;
    game.maker = maker;
    game.alone = alone;
    game.sitOut = alone ? (maker + 2) % 4 : null;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, trump); });
    game.turn = turn ?? game.nextActive(game.dealer);
    game.trickNo = trickNo;
    game.teamTricks = [...teamTricks];
    game.trick = [];
    game.tricksDone = [];
    game.played = [];
    if (scores) game.scores = [...scores];
}

// 手番の人に順に出させる
export function playCards(game, cards) {
    cards.forEach(card => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'play', card })) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, scores: game.scores, round: game.round, dealer: game.dealer, phase: game.phase, upcard: game.upcard, upState: game.upState,
    bids: game.bids, trump: game.trump, maker: game.maker, alone: game.alone, sitOut: game.sitOut, trick: game.trick, trickNo: game.trickNo,
    tricksDone: game.tricksDone, turn: game.turn, played: game.played, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
