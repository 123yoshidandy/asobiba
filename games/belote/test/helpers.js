import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 出す段階にして、切り札・手札・手番などを決める
export function setup(game, { trump = 'H', taker = 0, hands, turn, trickNo = 1, teamTricks = [0, 0], teamPoints = [0, 0], scores }) {
    game.phase = 'play';
    game.trump = trump;
    game.taker = taker;
    game.upState = 'taken';
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, trump); });
    const holder = game.players.find(p => p.hand.includes(`K${trump}`) && p.hand.includes(`Q${trump}`));
    game.beloteSeat = holder ? holder.id : null;
    game.belote = null;
    game.turn = turn ?? (game.dealer + 1) % 4;
    game.trickNo = trickNo;
    game.teamTricks = [...teamTricks];
    game.teamPoints = [...teamPoints];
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
    bids: game.bids, trump: game.trump, taker: game.taker, belote: game.belote, trick: game.trick, trickNo: game.trickNo,
    tricksDone: game.tricksDone, turn: game.turn, played: game.played, teamPoints: game.teamPoints, winners: game.winners,
    logs: game.logs, events: game.events, commands: game.commands
});
