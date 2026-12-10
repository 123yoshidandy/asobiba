import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 切り札・手札・手番などを決める（手札は少ない枚数でもよい。trickNo はこの配りで何回目のトリックか）
export function setup(game, { trump = 'H', hands, turn, trickNo = 1, teamTricks = [0, 0], scores }) {
    game.phase = 'play';
    game.trump = trump;
    game.trumpCard = null;
    game.trumpHeld = false;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, trump); });
    game.turn = turn ?? (game.dealer + 1) % 4;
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
    players: game.players, scores: game.scores, round: game.round, dealer: game.dealer, phase: game.phase, trump: game.trump, trumpCard: game.trumpCard,
    trumpHeld: game.trumpHeld, trick: game.trick, trickNo: game.trickNo, tricksDone: game.tricksDone, turn: game.turn, played: game.played,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
