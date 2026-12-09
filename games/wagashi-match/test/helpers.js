import { createGame, applyCommand, legalMoves, mixSeed, SPECIAL } from '../public/js/game.js';

// 種類の並び（行ごとの配列）から、その大きさの盤の局面を作る（specials は { マス: 特別 }）
export function customGame(rows, { specials = {}, seed = 1, mode = 'relax' } = {}) {
    const base = createGame({ seed, mode });
    return { ...base, cols: rows[0].length, rows: rows.length, tiles: rows.flat(), specials: rows.flat().map((_, i) => specials[i] ?? SPECIAL.NONE) };
}

// できる手から、シードで決まる順に選んで進める（steps 手まで。終わったら止める）
export function playRandomly(seed, steps, mode = 'moves') {
    const game = createGame({ seed, mode });
    let pick = mixSeed(seed, 0);
    for (let i = 0; i < steps && !game.over; i++) {
        pick = mixSeed(pick, i);
        const moves = legalMoves(game);
        applyCommand(game, { type: 'swap', ...moves[pick % moves.length] });
    }
    return game;
}
