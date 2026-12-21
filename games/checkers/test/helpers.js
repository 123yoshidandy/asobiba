import Game from '../public/js/game.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu) {
    return new Game(players(cpu));
}

// 盤を8行の文字列で作る。r 赤の駒・w 白の駒・R 赤のキング・W 白のキング・. 空き（1行目が上の段）
export function boardOf(rows) {
    const code = { '.': 0, r: 1, w: 2, R: 3, W: 4 };
    if (rows.length !== 8 || rows.some(row => row.length !== 8)) throw new Error('盤は 8×8 で書く');
    return rows.join('').split('').map(ch => code[ch]);
}

// 盤の左上に小さな盤を置く（残りは空き）
export function boardFrom(small) {
    const rows = Array.from({ length: 8 }, (_, r) => (small[r] ?? '').padEnd(8, '.'));
    return boardOf(rows);
}

export function setPosition(game, rows, current = 0) {
    game.board = boardOf(rows);
    game.current = current;
    return game;
}

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// 手を名前で書く（'c3-d4' や 'c3x e5xg7'）
export function pathOf(text) {
    return text.split(/[-x×]/).map(name => (8 - Number(name[1])) * 8 + (name.charCodeAt(0) - 97));
}

// 盤を決めた局面から始めるゲーム（同じ局面の数え方も、その盤から始める）
export function gameFrom(board, { current = 0, redSeat = 0, cpu = [false, false], options = {} } = {}) {
    const game = new Game(players(cpu), { redSeat, ...options });
    game.board = board;
    game.current = current;
    game.seen = { [`${current}${board.join('')}`]: 1 };
    return game;
}
