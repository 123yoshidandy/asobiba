/**
 * CPU どうしを対戦させて、勝率と、1番で取れる割合を数える（先手は半分ずつ入れ替える）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強い方] [弱い方]
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

export function playMatch({ levels, seed }) {
    const game = new Game(levels.map((_, i) => ({ name: `CPU${i + 1}`, isCPU: true })), { seed });
    while (!game.isOver()) if (!runCpuStep(game, game.turn, levels[game.turn])) break;
    return game;
}

// seedBase は開始番号（1なら最初から）。続きの番号を渡すと、その先の対局を打つ
export function runMatches({ games = 100, a = 'strong', b = 'normal', seedBase = 1 } = {}) {
    const count = { a: 0, b: 0, draw: 0, stuck: 0, turns: 0 };
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const seat = k % 2;
        const game = playMatch({ levels: seat === 0 ? [a, b] : [b, a], seed: 1000 + k });
        count.turns += game.turns / games;
        if (!game.isOver()) count.stuck++;
        else if (game.winner === 'draw') count.draw++;
        else count[game.winner === seat ? 'a' : 'b']++;
    }
    count.turns = Math.round(count.turns);
    return { ...count, winsA: count.a, winsB: count.b, draws: count.draw, finished: games - count.stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 100, a, b] = process.argv.slice(2);
    for (const [x, y] of a ? [[a, b]] : [['strong', 'normal'], ['normal', 'easy'], ['strong', 'easy']]) console.log(x, y, runMatches({ games: Number(games), a: x, b: y }));
}
