import Game from '../public/js/game.js';

export const players = (cpu = [false, false], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

// 2人とも並べ終えた対局（手前の段の番号 4〜7 が良いおばけ）
export function started({ seed = 1, goods = [[4, 5, 6, 7], [4, 5, 6, 7]], cpu } = {}) {
    const game = new Game(players(cpu), { seed });
    goods.forEach((good, seat) => game.applyCommand(seat, { type: 'setup', good }));
    return game;
}

// 盤を直接並べる。list：[席, 正体, マス]
export function setBoard(game, list, current = 0) {
    game.board.fill(-1);
    const next = [0, 0];
    // 並べない駒は、数に入れない（外へ出た扱い）
    game.pieces.forEach(p => { p.alive = false; p.sq = -1; p.escaped = true; });
    list.forEach(([seat, type, sq]) => {
        const p = game.pieces[seat * 8 + next[seat]++];
        Object.assign(p, { type, sq, alive: true, escaped: false });
        game.board[sq] = p.id;
    });
    game.current = current;
    return game;
}

// seat の type の駒が n 体、もう取られていたことにする
export function alreadyLost(game, seat, type, n) {
    game.pieces.filter(p => p.seat === seat && !p.alive).slice(0, n).forEach(p => Object.assign(p, { type, escaped: false }));
    return game;
}

export const move = (game, from, to) => game.applyCommand(game.current, { type: 'move', from, to });

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}
