import Game, { sortHand } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4) => new Game(players(count), { seed });

// 入れ替えを終えた局面にして、手札・上の札・下の札・場・手番を決める
// 指定しない席は、下の札を1枚だけ持たせる（札がなくなって、上がりにならないように）
export function setup(game, { hands, ups = [], downs = [], pile = [], drawPile = [], turn = 0 }) {
    game.players.forEach((p, seat) => {
        p.hand = sortHand([...(hands[seat] ?? [])]);
        p.up = sortHand([...(ups[seat] ?? [])]);
        p.down = [...(downs[seat] ?? ['4X'])];
    });
    game.pile = [...pile];
    game.drawPile = [...drawPile];
    game.gone = [];
    game.known = game.players.map(() => []);
    game.ready = game.players.map(() => true);
    game.phase = 'play';
    game.turn = turn;
}

export const play = (game, ...cards) => game.applyCommand(game.turn, { type: 'play', cards });
export const blind = (game, index = 0) => game.applyCommand(game.turn, { type: 'blind', index });
export const take = (game) => game.applyCommand(game.turn, { type: 'take' });

// 入れ替えを何もせずに終えて、始める
export function startPlay(game) {
    game.players.forEach(p => game.applyCommand(p.id, { type: 'ready' }));
    return game;
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, pile: game.pile, gone: game.gone, drawPile: game.drawPile,
    ready: game.ready, known: game.known, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
