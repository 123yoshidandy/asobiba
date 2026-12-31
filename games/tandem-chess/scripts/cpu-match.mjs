/**
 * CPU の組どうしを対局させて、強さを勝率で測る
 *
 *   npm run cpu-match -w games/tandem-chess -- [A の強さ] [B の強さ] [局数]
 *     例：npm run cpu-match -w games/tandem-chess -- strong normal 100
 * 同じ対局にならないように、最初の4手は乱数で指す。どちらの組が先に指すかは、局ごとに入れ替える
 */

import { fileURLToPath } from 'node:url';
import Game from '../public/js/game.js';
import { runCpuStep, PROFILES, normalizeLevel } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

// scripts/cpu-strength.mjs が使う。1局ごとに組を入れ替える（最初の4手は乱数）
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const team = seed % 2; // a の組
        const game = new Game(Array.from({ length: 4 }, (_, i) => ({ name: `P${i}`, isCPU: true })), { seed });
        const random = createRandom(seed * 31);
        let moved = true;
        while (moved && !game.isOver()) {
            const seat = game.turn;
            if (game.moveCount < 4) {
                const legal = game.legalFor(seat);
                const uci = legal[Math.floor(random() * legal.length)];
                game.applyCommand(seat, { type: 'move', from: uci.slice(0, 2), to: uci.slice(2, 4) });
            } else moved = runCpuStep(game, seat, PROFILES[normalizeLevel(seat % 2 === team ? a : b)]);
        }
        if (!game.isOver()) r.stuck++;
        else if (game.winnerTeam === null) r.draws++;
        else if (game.winnerTeam === team) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [a = 'strong', b = 'normal', games = '50'] = process.argv.slice(2);
    const levels = [normalizeLevel(a), normalizeLevel(b)];
    const result = { a: 0, b: 0, draw: 0, moves: 0 };

    for (let seed = 1; seed <= Number(games); seed++) {
        const game = new Game(Array.from({ length: 4 }, (_, i) => ({ name: `P${i}`, isCPU: true })), { seed });
        const teamA = seed % 2;
        const random = createRandom(seed * 31);
        while (!game.isOver()) {
            const seat = game.turn;
            if (game.moveCount < 4) {
                const legal = game.legalFor(seat);
                const uci = legal[Math.floor(random() * legal.length)];
                game.applyCommand(seat, { type: 'move', from: uci.slice(0, 2), to: uci.slice(2, 4) });
            } else if (!runCpuStep(game, seat, PROFILES[levels[seat % 2 === teamA ? 0 : 1]])) {
                throw new Error(`種 ${seed}：手が進まない`);
            }
        }
        result.moves += game.moveCount;
        if (game.winnerTeam === null) result.draw++;
        else result[game.winnerTeam === teamA ? 'a' : 'b']++;
    }

    console.log(`${levels[0]} ${result.a}勝 / ${levels[1]} ${result.b}勝 / 引き分け ${result.draw}（平均 ${Math.round(result.moves / Number(games))}手）`);
}
