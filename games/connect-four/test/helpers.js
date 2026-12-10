import Game from '../public/js/game.js';
import { EMPTY, RED, YELLOW } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu) {
    return new Game(players(cpu));
}

// 盤を6行の文字列で作る。R 赤・Y 黄・. 空き（1行目が一番上の段）
export function boardOf(rows) {
    const code = { '.': EMPTY, R: RED, Y: YELLOW };
    return rows.join('').split('').map(ch => code[ch]);
}

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// 列の並びで、交互に落とす
export function playCols(game, cols) {
    cols.forEach(col => {
        if (!game.applyCommand(game.current, { type: 'drop', col })) throw new Error(`落とせません: ${col} ${game.lastError}`);
    });
    return game;
}
