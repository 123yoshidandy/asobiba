// CPU どうしを対局させて、強さの差を測る。使い方: node scripts/cpu-match.mjs [局数] [強さ,強さ]
import { fileURLToPath } from 'node:url';
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

// scripts/cpu-strength.mjs が使う。1局ごとに席を入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const levels = swap ? [b, a] : [a, b];
        const game = new Game([{ name: 'P0', isCPU: true }, { name: 'P1', isCPU: true }], { seed });
        for (let step = 0; step < 5000 && !game.isOver(); step++) runCpuStep(game, game.actors()[0], levels[game.actors()[0]]);
        if (!game.isOver()) { r.stuck++; continue; }
        const winner = game.winners.length !== 1 ? null : game.winners[0];
        if (winner === null) r.draws++;
        else if ((winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const games = Number(process.argv[2] ?? 100);
    const levels = (process.argv[3] ?? 'strong,normal').split(',');
    const wins = levels.map(() => 0);
    let commands = 0;
    for (let seed = 1; seed <= games; seed++) {
        const seatLevel = levels.map((_, seat) => (seat + seed) % levels.length);
        const game = new Game(levels.map((_, i) => ({ name: `P${i}`, isCPU: true })), { seed });
        while (!game.isOver()) runCpuStep(game, game.actors()[0], levels[seatLevel[game.actors()[0]]]);
        commands += game.commands.length;
        seatLevel.forEach((who, seat) => { if (game.winners.includes(seat)) wins[who] += 1 / game.winners.length; });
    }
    console.log(`${games}局、1局 ${Math.round(commands / games)}手`);
    levels.forEach((level, i) => console.log(`${i + 1} ${level}: 勝率 ${(wins[i] / games * 100).toFixed(1)}%`));
}
