/**
 * CPU どうしを対戦させて、勝率を数える（席は半分ずつ入れ替える）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強い方] [弱い方]
 */

import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ levels, seed }) {
    const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed });
    for (let i = 0; i < 200 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES[levels[game.turn]]);
    return game;
}

// seedBase は開始番号（1なら最初から）。続きの番号を渡すと、その先の対局を打つ
export function runMatches({ games = 1000, a = 'strong', b = 'normal', seedBase = 1 } = {}) {
    const count = { a: 0, b: 0, draw: 0, stuck: 0 };
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const seat = k % 2; // a の席
        const levels = seat === 0 ? [a, b] : [b, a];
        const game = playMatch({ levels, seed: 1000 + k });
        if (!game.isOver()) count.stuck++;
        else if (game.winner === 'draw') count.draw++;
        else count[game.winner === seat ? 'a' : 'b']++;
    }
    return { ...count, winsA: count.a, winsB: count.b, draws: count.draw, finished: games - count.stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 1000, a, b] = process.argv.slice(2);
    for (const [x, y] of a ? [[a, b]] : [['strong', 'normal'], ['normal', 'easy'], ['strong', 'easy']]) console.log(x, y, runMatches({ games: Number(games), a: x, b: y }));
}
