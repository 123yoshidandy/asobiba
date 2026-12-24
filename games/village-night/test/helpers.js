import Game from '../public/js/game.js';

export const players = (count = 6, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 6) => new Game(players(count), { seed });
export const seatsOf = (game, role) => game.players.filter(p => p.role === role).map(p => p.id);
// 夜の操作を全員ぶん済ませる（pick(席) が相手を返す）
export const playNight = (game, pick = (seat) => game.targets(seat)[0]) => {
    game.actors().forEach(seat => game.applyCommand(seat, { type: 'night', target: pick(seat) }));
};
export const passDay = (game) => {
    while (game.phase === 'talk') game.applyCommand(game.actors()[0], { type: 'say', kind: 'pass' });
};
