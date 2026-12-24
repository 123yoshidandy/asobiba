// CPU どうしを対局させて、強さの差を測る。使い方: node scripts/cpu-match.mjs [局数] [強さ,強さ,…] [700|1000]
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const games = Number(process.argv[2] ?? 200);
const levels = (process.argv[3] ?? 'strong,normal').split(',');
const target = process.argv[4] ?? '700';
const wins = levels.map(() => 0);
let commands = 0;
for (let seed = 1; seed <= games; seed++) {
    const seatLevel = levels.map((_, seat) => (seat + seed) % levels.length);
    const game = new Game(levels.map((_, i) => ({ name: `P${i}`, isCPU: true })), { seed, target });
    while (!game.isOver()) runCpuStep(game, game.actors()[0], levels[seatLevel[game.actors()[0]]]);
    commands += game.commands.length;
    seatLevel.forEach((who, seat) => { if (game.winners.includes(seat)) wins[who] += 1 / game.winners.length; });
}
console.log(`${games}局（${target}km）、1局 ${Math.round(commands / games)}手`);
levels.forEach((level, i) => console.log(`${i + 1} ${level}: 勝率 ${(wins[i] / games * 100).toFixed(1)}%`));
