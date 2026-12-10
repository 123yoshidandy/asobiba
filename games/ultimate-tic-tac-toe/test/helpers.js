import Game from '../public/js/game.js';
import { X, O, emptyCells, computeOwners, forcedBoard } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 小盤ごとの 9文字（X 朱・O 藍・. 空き）から、81個の印を作る。specs は { 小盤の番号: '9文字' }
export function cellsOf(specs = {}) {
    const cells = emptyCells();
    Object.entries(specs).forEach(([b, text]) => [...text].forEach((ch, c) => { cells[Number(b) * 9 + c] = ch === 'X' ? X : ch === 'O' ? O : 0; }));
    return cells;
}

// ゲームの盤を、途中の場面に書き換える（cells から持ち主・送り先を計算し直す）。current は手番の席、forced は送り先（省くと、直前の手 lastSq から決める）
export function setBoard(game, cells, { current = game.current, forced = null, lastSq = null } = {}) {
    game.cells = [...cells];
    game.owners = computeOwners(game.cells);
    game.forced = forced ?? forcedBoard(game.owners, lastSq);
    game.current = current;
    game.ply = game.cells.filter(Boolean).length;
    return game;
}

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// マスの番号の並びで、交互に打つ
export function playSquares(game, squares) {
    squares.forEach(s => {
        if (!game.applyCommand(game.current, { type: 'place', sq: s })) throw new Error(`打てません: ${s} ${game.lastError}`);
    });
    return game;
}

// 打てる手から、シード付きの乱数で選んで最後まで打つ
export function playRandom(game, random, limit = 100) {
    for (let i = 0; i < limit && !game.isOver(); i++) {
        const moves = game.moves();
        game.applyCommand(game.current, { type: 'place', sq: moves[Math.floor(random() * moves.length)] });
    }
    return game;
}
