import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export const newGame = (cpu = [false, false], options = {}) => new Game(players(cpu), options);

export const give = (game, piece) => game.applyCommand(game.current, { type: 'give', piece });
export const place = (game, to) => game.applyCommand(game.current, { type: 'place', to });

// [駒, マス] の順に、渡して置く
export function play(game, turns) {
    turns.forEach(([piece, to]) => {
        if (!give(game, piece) || !place(game, to)) throw new Error(`打てません: ${piece} → ${to} (${game.lastError})`);
    });
    return game;
}

// どの4つの並びもそろわない、16個の置き方（マス 0〜15 に置く駒。2×2 の四角は考えない）
export const DRAW_BOARD = (() => {
    const lines = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], [0, 5, 10, 15], [3, 6, 9, 12]];
    const board = [];
    const fits = () => lines.every(line => {
        if (line.some(c => board[c] === undefined)) return true;
        const values = line.map(c => board[c]);
        const and = values.reduce((a, v) => a & v, 15);
        const nor = values.reduce((a, v) => a & ~v, 15);
        return (and | nor) === 0;
    });
    const search = (cell) => {
        if (cell === 16) return true;
        for (let p = 0; p < 16; p++) {
            if (board.includes(p)) continue;
            board[cell] = p;
            if (fits() && search(cell + 1)) return true;
            board.length = cell;
        }
        return false;
    };
    search(0);
    return board;
})();

export { suggest };

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}
