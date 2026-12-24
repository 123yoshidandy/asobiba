// CPU どうしを対局させて、強さの差を測る。使い方: node scripts/cpu-match.mjs [局数] [強さ,強さ]
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const games = Number(process.argv[2] ?? 100);
const levels = (process.argv[3] ?? 'strong,normal').split(',');
const wins = [0, 0];
let commands = 0;
for (let seed = 1; seed <= games; seed++) {
    const seatLevel = seed % 2 ? [0, 1] : [1, 0];
    const game = new Game([{ name: 'P0', isCPU: true }, { name: 'P1', isCPU: true }], { seed });
    while (!game.isOver()) runCpuStep(game, game.actors()[0], levels[seatLevel[game.actors()[0]]]);
    commands += game.commands.length;
    seatLevel.forEach((who, seat) => { if (game.winners.includes(seat)) wins[who] += 1 / game.winners.length; });
}
console.log(`${games}局、1局 ${Math.round(commands / games)}手`);
levels.forEach((level, i) => console.log(`${level}: 勝率 ${(wins[i] / games * 100).toFixed(1)}%`));
