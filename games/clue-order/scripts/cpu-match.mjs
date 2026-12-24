/**
 * CPU だけの卓で遊ばせて、成功率と、1題あたりの失敗の枚数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [人数]（random は、言葉も場所も無作為）
 */

import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

export function playMatch({ level, seed, count = 4 }) {
    const game = new Game(Array.from({ length: count }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true })), { seed });
    const random = createRandom(seed + 1);
    let missed = 0;
    for (let i = 0; i < 500 && !game.isOver(); i++) {
        const seat = game.actors()[0];
        if (level !== 'random') runCpuStep(game, seat, PROFILES[level]);
        else if (game.phase === 'reveal') game.applyCommand(seat, { type: 'next' });
        else if (game.phase === 'place') game.applyCommand(seat, { type: 'place', pos: Math.floor(random() * (game.row.length + 1)) });
        else while (!game.applyCommand(seat, { type: 'clue', word: Math.floor(random() * 20) })) continue;
        if (game.phase === 'reveal' || game.isOver()) {
            if (game.commands.at(-1).command.type === 'place') missed += game.result.missed.length;
        }
    }
    return { game, missed };
}

export function runMatches({ games, level, count }) {
    let wins = 0;
    let missed = 0;
    let rounds = 0;
    let stuck = 0;
    for (let i = 0; i < games; i++) {
        const r = playMatch({ level, seed: 1000 + i, count });
        if (!r.game.isOver()) stuck++;
        if (r.game.won) wins++;
        missed += r.missed;
        rounds += r.game.round;
    }
    return { level, count, win: +(wins / games).toFixed(3), missPerRound: +(missed / rounds).toFixed(2), stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 1000, count = 4] = process.argv.slice(2);
    for (const level of ['strong', 'normal', 'easy', 'random']) console.log(runMatches({ games: Number(games), level, count: Number(count) }));
}
