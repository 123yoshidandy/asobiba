import Game from '../public/js/game.js';
import { RED, WHITE, ARROW, emptyBoard, cellOf, legalMoves } from '../public/js/rules.js';
import { randomMove } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：朱・白・矢のマス番号の並びから（n は盤の大きさ）
export function boardOf(n, reds = [], whites = [], arrows = []) {
    const board = emptyBoard(n);
    reds.forEach(s => { board[s] = RED; });
    whites.forEach(s => { board[s] = WHITE; });
    arrows.forEach(s => { board[s] = ARROW; });
    return board;
}

export const sq = (r, c, n = 10) => cellOf(r, c, n);

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// 手番の人の、すべての手の先頭
export function firstLegal(game) {
    const [move] = legalMoves(game.board, game.size, game.seatColor(game.current));
    return { type: 'move', ...move };
}

// シード付きの無作為な手で、ply 手（か、終わるまで）打つ
export function playRandom(game, seed, ply = 20) {
    const random = createRandom(seed);
    for (let i = 0; i < ply && !game.isOver(); i++) {
        const move = randomMove(createGameView(game, game.current), random);
        if (!game.applyCommand(game.current, { type: 'move', ...move })) throw new Error(`打てません: ${game.lastError}`);
    }
    return game;
}

// 盤を指定した局面から始めるための、記録を使わない設定（テスト専用：駒を直接置く）
export function gameWith(n, reds, whites, arrows = [], { current = 0 } = {}) {
    const game = newGame([false, false], { size: n });
    game.board = boardOf(n, reds, whites, arrows);
    game.current = current;
    return game;
}
