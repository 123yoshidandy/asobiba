import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 5 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { rules, rounds } = {}) => new Game(players(), { seed, rules, rounds });

// 配ったあとの状態を、決めた手札と関係にして、出す段階にする
// trump：切り札のマーク、hands：席ごとの手札、kankei：関係の2席、turn：始める席、trickNo：何回目のトリックか
export function setupPlay(game, { hands, trump = 'H', kankei = [0, 1], turn = 0, trickNo = 2, revealed = [] }) {
    game.phase = 'play';
    game.trump = trump;
    game.trumpAce = `A${trump}`;
    game.kankei = [...kankei];
    game.revealed = [...revealed];
    hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.trick = [];
    game.trickNo = trickNo;
    game.turn = turn;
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

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, dealNo: game.dealNo, phase: game.phase, turn: game.turn, trump: game.trump,
    kankei: game.kankei, revealed: game.revealed, trick: game.trick, trickNo: game.trickNo, played: game.played, history: game.history,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
