// CPU どうしの対戦で、強さの差を測る。席は交代しながら数える
// 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [盤の大きさ] [障害物]
import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel } from '../public/js/cpu-player.js';

const [games = '50', a = 'strong', b = 'normal', size = 'standard', obstacles = 'none'] = process.argv.slice(2);
const score = { a: 0, b: 0, draw: 0 };
for (let i = 0; i < Number(games); i++) {
    const swap = i % 2 === 1;
    const levels = [a, b].map(normalizeLevel);
    if (swap) levels.reverse();
    const game = new Game(levels.map((cpuLevel, k) => ({ name: `CPU${k + 1}`, isCPU: true, cpuLevel })), { seed: 1000 + i, size, obstacles, wins: 1 });
    for (let step = 0; step < 5000 && !game.isOver(); step++) runCpuStep(game);
    if (!game.isOver()) throw new Error(`${i} 局目が終わりません`);
    if (game.winners.length !== 1) score.draw++;
    else score[(game.winners[0] === 0) !== swap ? 'a' : 'b']++;
}
console.log(`${a} ${score.a} 勝、${b} ${score.b} 勝、引き分け ${score.draw}（${games} 局）`);
