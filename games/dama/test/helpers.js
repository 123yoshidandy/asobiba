import Game from '../public/js/game.js';
import { cellOf, positionKey, sideOfSeat } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: c ? level : null }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：黒の駒・白の駒・黒の王・白の王の [行, 列] の並びから
export function boardOf(first = [], second = [], firstKings = [], secondKings = []) {
    const board = Array(64).fill(0);
    first.forEach(([r, c]) => { board[cellOf(r, c)] = 1; });
    second.forEach(([r, c]) => { board[cellOf(r, c)] = 2; });
    firstKings.forEach(([r, c]) => { board[cellOf(r, c)] = 3; });
    secondKings.forEach(([r, c]) => { board[cellOf(r, c)] = 4; });
    return board;
}

// 前の版（取った駒を手の終わりまで盤に残す決まり）で指した記録。最後の白の王の取りは、今の決まりでは最多でない
export const OLD_RECORD = [[40, 32], [19, 27], [43, 35], [27, 43, 59], [32, 33], [59, 56], [50, 51], [56, 32, 34, 50]]
    .map((path, i) => ({ playerId: i % 2, command: { type: 'move', path } }));

export const sq = ([r, c]) => cellOf(r, c);
// [行, 列] の並びを、手の path にする
export const pathOf = (...points) => points.map(sq);

// 盤を差し替けたゲーム（途中の局面を作る）。current：手番の席（0 が黒）
export function gameWith(board, { current = 0, cpu = [false, false], level = 'normal', firstSeat = 0 } = {}) {
    const game = newGame(cpu, { firstSeat });
    game.board = [...board];
    game.current = current;
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
    game.seen = new Map([[positionKey(game.board, sideOfSeat(game.current, game.firstSeat)), 1]]);
    return game;
}

export function snapshot(game) {
    const { lastError, seen, ...rest } = game;
    return JSON.stringify({ ...rest, seen: [...seen] });
}

export const move = (game, ...path) => {
    if (!game.applyCommand(game.current, { type: 'move', path })) throw new Error(`指せません: ${path.join('-')} ${game.lastError}`);
    return game;
};
