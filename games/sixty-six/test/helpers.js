import Game, { sortCards, DECK } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 2 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 配りの途中の状態を決める。stock の最後の1枚が表向きの切り札（trump のスートにそろえておく）
export function setup(game, { trump = 'H', hands, stock = [], turn = 0, points, tricks, closedBy = null, closeOppTricks = 0, gamePoints } = {}) {
    game.trump = trump;
    hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, trump); });
    game.stock = [...stock];
    game.turn = turn;
    game.trick = [];
    game.tricksDone = [];
    // 配りに出ていない札（手札にも山札にもない札）は、出た札として数える
    const inPlay = new Set([...hands.flat(), ...stock]);
    game.played = DECK.filter(c => !inPlay.has(c));
    game.melds = [];
    game.swaps = [];
    game.closedBy = closedBy;
    game.closeOppTricks = closeOppTricks;
    game.dealResult = null;
    if (points) points.forEach((p, i) => { game.players[i].points = p; });
    if (tricks) tricks.forEach((t, i) => { game.players[i].tricks = t; });
    if (gamePoints) game.gamePoints = [...gamePoints];
}

// 手番の人に順に操作させる。文字列は出す札、オブジェクトはそのまま操作
export function act(game, ...steps) {
    steps.forEach(step => {
        const seat = game.turn;
        const command = typeof step === 'string' ? { type: 'play', card: step } : step;
        if (!game.applyCommand(seat, command)) throw new Error(`${seat} ${JSON.stringify(command)}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, gamePoints: game.gamePoints, round: game.round, dealer: game.dealer, phase: game.phase, trump: game.trump,
    stock: game.stock, closedBy: game.closedBy, trick: game.trick, tricksDone: game.tricksDone, turn: game.turn, played: game.played,
    melds: game.melds, swaps: game.swaps, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
