import Game, { sortCards, cardValue } from '../public/js/game.js';

export const players = (cpu = false) => [{ name: 'P1', isCPU: cpu }, { name: 'P2', isCPU: cpu }];
export const makeGame = (seed = 1, { target } = {}) => new Game(players(), { seed, target });

// ペギングの途中の局面を作る。dealer の逆（親でない人）が先に出す
export function setupPlay(game, { hands, dealer = 1, turn, starter = '2C', crib = ['AC', 'AD', 'AH', 'AS'], count = 0, sequence = [], scores } = {}) {
    game.phase = 'play';
    game.dealer = dealer;
    game.turn = turn ?? 1 - dealer;
    game.starter = starter;
    game.crib = [...crib];
    game.cribDone = [true, true];
    game.sequence = sequence.map(([seat, card]) => ({ seat, card }));
    game.count = count || game.sequence.reduce((sum, s) => sum + cardValue(s.card), 0);
    game.show = null;
    hands.forEach((hand, seat) => {
        game.players[seat].hand = sortCards(hand);
        game.players[seat].kept = sortCards(hand);
        game.players[seat].played = [];
    });
    if (scores) scores.forEach((score, seat) => { game.players[seat].score = score; game.players[seat].back = score; });
}

export const send = (game, seat, command) => game.applyCommand(seat, command);

// クリブに出して、ペギングを始める（手札は4枚ずつになる）
export function startPlaying(game) {
    for (const seat of [0, 1]) {
        const ok = send(game, seat, { type: 'crib', cards: game.players[seat].hand.slice(0, 2) });
        if (!ok) throw new Error(game.lastError);
    }
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, dealer: game.dealer, deck: game.deck, crib: game.crib,
    thrown: game.thrown, starter: game.starter, count: game.count, sequence: game.sequence, show: game.show, winners: game.winners,
    logs: game.logs, events: game.events, commands: game.commands
});
