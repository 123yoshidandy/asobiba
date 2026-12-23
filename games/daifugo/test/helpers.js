import Game, { sortCards, analyzePlay } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { count = 4, rules, rounds } = {}) => new Game(players(count), { seed, rules, rounds });
export const ALL_RULES = { stairs: true, revolution: true, eight: true, fall: true, bind: true, spade3: true, jback: true };
export const NO_RULES = { stairs: true, revolution: false, eight: false, fall: false, bind: false, spade3: false, jback: false };

// 出す段階にして、手札・手番・場の札などを決める（field は、札の配列と出した席で書く）
export function setup(game, { hands, turn = 0, field = null, revolution = false, ranking, round }) {
    game.phase = 'play';
    game.tribute = [];
    if (hands) hands.forEach((hand, seat) => {
        game.players[seat].hand = sortCards(hand);
        game.players[seat].out = hand.length === 0;
    });
    game.turn = turn;
    game.revolution = revolution;
    game.jback = false;
    game.lock = null;
    game.passes = [];
    game.finished = [];
    game.fallen = null;
    game.field = field ? { seat: field.seat, ...analyzePlay(field.cards, revolution) } : null;
    if (ranking) game.ranking = ranking;
    if (round) game.round = round;
}

export const play = (game, seat, cards) => game.applyCommand(seat, { type: 'play', cards });
export const pass = (game, seat) => game.applyCommand(seat, { type: 'pass' });

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, field: game.field, revolution: game.revolution,
    jback: game.jback, lock: game.lock, passes: game.passes, played: game.played, finished: game.finished, fallen: game.fallen,
    ranking: game.ranking, tribute: game.tribute, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
