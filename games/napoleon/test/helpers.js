import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 5 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { rules, rounds } = {}) => new Game(players(), { seed, rules, rounds });

// 宣言・捨てる・指名まで進んだことにして、出す段階にする
// trump：切り札のマーク（null なら切り札なし）、hands：席ごとの手札、adjutant：{ card, seat }（seat が null ならひとり）
export function setupPlay(game, { hands, trump = 'H', count = 14, napoleon = 0, adjutant = { card: 'AH', seat: 1 }, turn, trickNo = 2 }) {
    game.phase = 'play';
    game.contract = { seat: napoleon, count, suit: trump ?? 'N' };
    game.highest = { ...game.contract };
    hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.kitty = [];
    game.discards = [];
    game.adjutantMode = 'card';
    game.adjutantCard = adjutant.card;
    game.adjutant = adjutant.seat;
    game.adjutantSet = true;
    game.revealed = false;
    game.trick = [];
    game.trickNo = trickNo;
    game.turn = turn ?? napoleon;
    game.played = [];
    game.history = [];
    game.players.forEach(p => { p.faces = 0; p.taken = []; });
}

// 手番の人に順に出させる（ジョーカーで始めるときは、suit を { card, suit } で渡す）
export function playCards(game, plays) {
    plays.forEach(entry => {
        const { card, suit } = typeof entry === 'string' ? { card: entry } : entry;
        const seat = game.turn;
        const command = suit ? { type: 'play', card, suit } : { type: 'play', card };
        if (!game.applyCommand(seat, command)) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

// 宣言を、席の順に決める（bids：[[席, 枚数, マーク]・[席, 'pass']]）
export function bidAll(game, bids) {
    bids.forEach(([seat, count, suit]) => {
        const command = count === 'pass' ? { type: 'pass' } : { type: 'bid', count, suit };
        if (!game.applyCommand(seat, command)) throw new Error(`${seat} ${JSON.stringify(command)}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, dealNo: game.dealNo, phase: game.phase, turn: game.turn, contract: game.contract, highest: game.highest,
    bids: game.bids, passed: game.passed, kitty: game.kitty, discards: game.discards, adjutantMode: game.adjutantMode, adjutantCard: game.adjutantCard,
    adjutant: game.adjutant, revealed: game.revealed, trick: game.trick, trickNo: game.trickNo, played: game.played, history: game.history,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
