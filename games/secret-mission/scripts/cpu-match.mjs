// CPU どうしを対局させて、陣営の勝率を測る。使い方: node scripts/cpu-match.mjs [局数] [人数] [味方の強さ] [裏切り者の強さ]
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const [games = 200, count = 7, good = 'strong', bad = 'normal'] = process.argv.slice(2);
let wins = 0;
let commands = 0;
for (let seed = 1; seed <= Number(games); seed++) {
    const game = new Game(Array.from({ length: Number(count) }, (_, i) => ({ name: `P${i}`, isCPU: true })), { seed });
    while (!game.isOver()) {
        const seat = game.actors()[0];
        runCpuStep(game, seat, game.spy[seat] ? bad : good);
    }
    commands += game.commands.length;
    if (!game.spiesWin) wins++;
}
console.log(`${games}局 ${count}人、味方=${good} 裏切り者=${bad}：味方の勝率 ${(wins / games * 100).toFixed(1)}%、1局 ${Math.round(commands / games)}手`);
