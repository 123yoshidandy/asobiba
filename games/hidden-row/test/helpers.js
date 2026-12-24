import Game, { tileId, BLACK, WHITE } from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const B = (value) => tileId(BLACK, value);
export const W = (value) => tileId(WHITE, value);

// 席0の番から始める局面。rows：席ごとの札の id（[id, 表か]）。drawn：引いた札。deck：山
export function rig({ rows, drawn = null, deck = [] }) {
    const game = new Game(players(rows.length), { seed: 1 });
    game.turn = 0;
    rows.forEach((row, seat) => { game.players[seat].row = row.map(t => (Array.isArray(t) ? { id: t[0], open: t[1], not: [] } : { id: t, open: false, not: [] })); });
    game.drawn = drawn;
    game.deck = [...deck];
    return game;
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, deck: game.deck, drawn: game.drawn, turn: game.turn, phase: game.phase, last: game.last,
    outOrder: game.outOrder, winners: game.winners, deadline: game.deadline, logs: game.logs, commands: game.commands
});
