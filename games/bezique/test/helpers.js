import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 2 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 配りの途中の状態を決める。stock の最後の1枚が表向きの切り札（trump のスートにそろえておく）
// tables：席ごとの場の札（[{ card, kinds }]）
export function setup(game, { trump = 'H', hands, tables = [[], []], stock = [], turn = 0, scores, phase = 'play', lastWinner = null } = {}) {
    game.trump = trump;
    game.trumpFace = stock.at(-1) ?? null;
    game.trumpTakenBy = null;
    hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, trump); });
    tables.forEach((table, seat) => { game.players[seat].table = table.map(t => (typeof t === 'string' ? { card: t, kinds: [] } : t)); });
    game.stock = [...stock];
    game.turn = turn;
    game.phase = phase;
    game.trick = [];
    game.played = [];
    game.lastWinner = lastWinner;
    game.dealResult = null;
    game.players.forEach(p => { p.tricks = 0; p.brisques = 0; });
    if (scores) game.scores = [...scores];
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
    players: game.players, scores: game.scores, round: game.round, dealer: game.dealer, phase: game.phase, trump: game.trump,
    stock: game.stock, trick: game.trick, turn: game.turn, played: game.played, winners: game.winners, logs: game.logs,
    events: game.events, commands: game.commands
});
