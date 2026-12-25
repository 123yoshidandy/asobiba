// CPU どうしの対戦で、組の強さの差を測る。組の席は交代しながら数える
// 使い方: node scripts/cpu-match.mjs [試合数] [席0と2の強さ] [席1と3の強さ]
import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel } from '../public/js/cpu-player.js';

const [games = '20', a = 'strong', b = 'normal'] = process.argv.slice(2);
const score = { a: 0, b: 0, draw: 0 };
let hands = 0;
for (let i = 0; i < Number(games); i++) {
    const swap = i % 2;
    const levels = [normalizeLevel(a), normalizeLevel(b)];
    const game = new Game([0, 1, 2, 3].map(s => ({ name: `CPU${s + 1}`, isCPU: true, cpuLevel: levels[(s + swap) % 2] })), { seed: 500 + i });
    for (let step = 0; step < 4000 && !game.isOver(); step++) runCpuStep(game);
    if (!game.isOver()) throw new Error(`${i} 局目が終わりません`);
    hands += game.round;
    if (!game.winners.length) score.draw++;
    else score[(game.winners[0] + swap) % 2 === 0 ? 'a' : 'b']++;
}
console.log(`${a} ${score.a} 勝、${b} ${score.b} 勝、引き分け ${score.draw}（${games} 局、平均 ${(hands / Number(games)).toFixed(1)} 回）`);
