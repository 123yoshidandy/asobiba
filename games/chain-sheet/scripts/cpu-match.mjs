// CPU 同士の対戦と、1人遊びの平均点：node scripts/cpu-match.mjs [局数] [強さA] [強さB]
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const [rounds = '100', a = 'strong', b = 'normal'] = process.argv.slice(2);
const wins = [0, 0];
const totals = [0, 0];
let draws = 0;
for (let i = 0; i < Number(rounds); i++) {
    const levels = i % 2 ? [b, a] : [a, b];
    const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: i + 1 });
    let guard = 0;
    while (!game.isOver()) if (guard++ > 2000 || !runCpuStep(game, levels[game.actor()])) throw new Error(`進まない（${i + 1}局目）`);
    const scores = [game.score(0), game.score(1)];
    const ia = i % 2 ? 1 : 0;
    totals[0] += scores[ia];
    totals[1] += scores[1 - ia];
    if (scores[0] === scores[1]) draws += 1;
    else wins[scores[ia] > scores[1 - ia] ? 0 : 1] += 1;
}
console.log(`${a} ${wins[0]} 勝（平均 ${(totals[0] / rounds).toFixed(1)} 点）・${b} ${wins[1]} 勝（平均 ${(totals[1] / rounds).toFixed(1)} 点）・引き分け ${draws}`);
