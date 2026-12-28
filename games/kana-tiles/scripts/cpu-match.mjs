/**
 * CPU どうしで遊ばせて、強さの勝率と1手の時間を測る
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB]
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

// levels[i] が席 i の強さ
export function playMatch({ levels, seed }) {
    const game = new Game(levels.map((_, i) => ({ name: `CPU${i + 1}`, isCPU: true })), { seed });
    let slowest = 0;
    for (let i = 0; i < 600 && !game.isOver(); i++) {
        const from = performance.now();
        runCpuStep(game, levels[game.turn]);
        slowest = Math.max(slowest, performance.now() - from);
    }
    return { game, slowest };
}

// 2人で、席を入れ替えながら戦わせる
// seedBase は開始番号（1なら最初から）。続きの番号を渡すと、その先の対局を打つ
export function runMatches({ games = 20, a = 'strong', b = 'normal', seedBase = 1 } = {}) {
    let wins = 0;
    let stuck = 0;
    let draws = 0;
    let slowest = 0;
    let points = 0;
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const swap = k % 2 === 1;
        const result = playMatch({ levels: swap ? [b, a] : [a, b], seed: 1000 + k });
        const { game } = result;
        slowest = Math.max(slowest, result.slowest);
        points += game.scores[swap ? 1 : 0];
        if (!game.isOver()) stuck++;
        else if (game.winners.length !== 1) draws++;
        else if (game.winners[0] === (swap ? 1 : 0)) wins++;
    }
    return { a, b, games, win: +(wins / games).toFixed(3), pointsA: Math.round(points / games), stuck, slowestMs: Math.round(slowest), winsA: wins, winsB: games - wins - draws - stuck, draws, finished: games - stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 20, a, b] = process.argv.slice(2);
    const pairs = a ? [[a, b]] : [['strong', 'normal'], ['normal', 'easy']];
    for (const [x, y] of pairs) console.log(runMatches({ games: Number(games), a: x, b: y }));
}
