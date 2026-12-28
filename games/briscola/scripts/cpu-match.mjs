/**
 * CPU 同士を対戦させて、勝率を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB]
 *   A・B に random を書くと、手札からでたらめに出す。同じ配りを、先後を入れ替えて2回打つ
 */

import Game from '../public/js/game.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';

export function playMatch({ levels, seed }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true })), { seed });
    const random = createRandom(seed ^ 0x5a5a5a5a);
    let maxMs = 0;
    while (!game.isOver()) {
        const seat = game.turn;
        const view = createGameView(game, seat);
        const started = performance.now();
        const command = levels[seat] === 'random'
            ? { type: 'play', card: view.hand[Math.floor(random() * view.hand.length)] }
            : decide(view, levels[seat]);
        maxMs = Math.max(maxMs, performance.now() - started);
        if (!game.applyCommand(seat, command)) break;
    }
    return { game, maxMs };
}

// seedBase は開始番号（1なら最初から）。続きの番号を渡すと、その先の対局を打つ
export function runMatches({ games, a, b, budgetMs = Infinity, seedBase = 1 }) {
    const r = { played: 0, winsA: 0, winsB: 0, draws: 0, maxMs: 0 };
    const begin = performance.now();
    for (let i = 0; i < games && performance.now() - begin < budgetMs; i++) {
        const k = seedBase - 1 + i;
        const swap = k % 2 === 1;
        const seed = 1000 + Math.floor(k / 2) * 2; // 先に出す席が同じになるように、偶数にする
        const { game, maxMs } = playMatch({ levels: swap ? [b, a] : [a, b], seed });
        r.played++;
        r.maxMs = Math.max(r.maxMs, maxMs);
        if (!game.winners.length) r.draws++;
        else if ((game.winners[0] === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 200, a = 'strong', b = 'normal'] = process.argv.slice(2);
    console.log(runMatches({ games: Number(games), a, b, budgetMs: Number(process.env.BUDGET_MS ?? Infinity) }));
}
