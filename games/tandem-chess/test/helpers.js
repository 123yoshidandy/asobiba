import Game from '../public/js/game.js';
import { DROP_TYPES } from '../public/js/rules.js';

export const players = (cpu = false) => Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu, cpuLevel: cpu ? 'normal' : null }));
export const make = (options = {}) => new Game(players(), { seed: 1, ...options });

// 'e2e4' や 'N@f3' を、いまの番の席が指す
export const move = (game, uci) => game.applyCommand(game.turn, { type: 'move', from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promo: uci[4] } : {}) });

// 2面の盤の上と持ち駒の駒の総数
export function pieceCount(game) {
    let n = 0;
    for (const pos of game.boards) {
        for (let sq = 0; sq < 128; sq++) if (!(sq & 0x88) && pos.board[sq]) n++;
        for (const counts of pos.pocket) for (const type of DROP_TYPES) n += counts[type];
    }
    return n;
}
