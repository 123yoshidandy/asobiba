import Game, { sortHand } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 3 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// ビッドを飛ばして、宣言者・ゲームを決めたプレイの局面にする（手札・ビッド・スカートを指定する）
export function setupPlay(game, { hands, declarer = 0, game: gameType = 'H', bid = 18, isHand = false, skat, discarded, leader, taken }) {
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortHand(hand, gameType); });
    game.phase = 'play';
    game.declarer = declarer;
    game.bidValue = bid;
    game.gameType = gameType;
    game.isHand = isHand;
    if (skat) game.skat = skat;
    game.discarded = discarded ?? game.skat;
    game.spitzenCards = [...game.players[declarer].hand, ...game.discarded];
    game.trick = [];
    game.trickNo = 1;
    game.plays = [];
    game.turn = leader ?? game.forehand();
    game.players.forEach(p => { p.taken = []; p.wins = 0; });
    if (taken) taken.forEach((cards, seat) => { game.players[seat].taken = cards; });
    game.bid = { ...game.bid };
}

// 手番の人に順に出させる
export function playCards(game, cards) {
    cards.forEach(card => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'play', card })) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, bid: game.bid, declarer: game.declarer, gameType: game.gameType,
    isHand: game.isHand, skat: game.skat, discarded: game.discarded, trick: game.trick, trickNo: game.trickNo, turn: game.turn,
    plays: game.plays, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
