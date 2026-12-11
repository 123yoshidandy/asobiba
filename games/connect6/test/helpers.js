import Game from '../public/js/game.js';
import { cellOf, countEmpty } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: c ? level : null }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：黒・白の [行, 列] の並びから
export function boardOf(first = [], second = [], n = 15) {
    const board = Array(n * n).fill(0);
    first.forEach(([r, c]) => { board[cellOf(r, c, n)] = 1; });
    second.forEach(([r, c]) => { board[cellOf(r, c, n)] = 2; });
    return board;
}

export const sq = ([r, c], n = 15) => cellOf(r, c, n);

// 盤を差し替えた、途中の局面のゲーム（最初の1個は済んでいる＝1回に2個置く）。current：手番の席（0 が黒）
export function gameWith(board, { current = 0, cpu = [false, false], level = 'normal', firstSeat = 0, size = 15, turnNo = 4 } = {}) {
    const game = newGame(cpu, { size, firstSeat });
    game.board = [...board];
    game.empties = countEmpty(board);
    game.turnNo = turnNo;
    game.current = current;
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
    return game;
}

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// 今の手番の席が、石を置く
export const place = (game, ...sqs) => {
    if (!game.applyCommand(game.current, { type: 'place', sqs })) throw new Error(`置けません: ${sqs} ${game.lastError}`);
    return game;
};

// 空きマスの先頭から、今の手番で置く数だけ
export const firstEmpties = (board, need) => {
    const list = [];
    for (let i = 0; i < board.length && list.length < need; i++) if (board[i] === 0) list.push(i);
    return list;
};

// 黒の1個目を済ませた、2個ずつの段階のゲーム（黒が中央に1個）
export function openedGame(cpu = [false, false], options = {}) {
    const game = newGame(cpu, options);
    place(game, sq([7, 7], game.n));
    return game;
}
