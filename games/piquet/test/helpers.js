import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 2 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// トリックの途中の状態を決める（宣言は済んだことにする）。hands：席ごとの手札
export function setup(game, { hands, turn = 0, elder = 0, scores = [0, 0], phase = 'play', stock = [], tricks = [0, 0], history = [] } = {}) {
    game.elder = elder;
    game.dealer = 1 - elder;
    hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.players.forEach((p, seat) => { p.tricks = tricks[seat]; p.discards = []; });
    game.stock = [...stock];
    game.exchanged = phase === 'play' ? [0, 0] : [null, null];
    game.declaration = phase === 'play' ? { results: [], gains: [0, 0] } : null;
    game.revealed = [[], []];
    game.phase = phase;
    game.trick = [];
    game.history = history;
    game.turn = turn;
    game.scores = [...scores];
    game.dealStart = [...scores];
    game.dealResult = null;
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
    players: game.players, scores: game.scores, round: game.round, dealer: game.dealer, elder: game.elder, phase: game.phase,
    stock: game.stock, trick: game.trick, history: game.history, turn: game.turn, winners: game.winners, logs: game.logs,
    events: game.events, commands: game.commands, declaration: game.declaration, revealed: game.revealed, exchanged: game.exchanged
});
