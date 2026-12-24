// CPU 同士の対戦で、強さの差を確かめる
//   node scripts/cpu-match.mjs [対局数] [強さA] [強さB]
import { createGame } from '../public/js/game.js';
import { advance, createBrain } from '../public/js/driver.js';

const games = Number(process.argv[2] ?? 20);
const a = process.argv[3] ?? 'strong';
const b = process.argv[4] ?? 'normal';
const score = [0, 0, 0];
let frames = 0;
for (let i = 0; i < games; i++) {
    const match = createGame(1000 + i, 'cpu', 'normal');
    // 席の有利不利をならすために、1 局ごとに入れ替える
    const swap = i % 2 === 1;
    const brains = [createBrain(swap ? b : a, 0), createBrain(swap ? a : b, 1)];
    while (match.phase !== 'over' && match.frame < 60 * 600) advance(match, brains);
    frames += match.frame;
    if (match.winner === null || match.winner === -1) score[2]++;
    else score[(match.winner === 0) !== swap ? 0 : 1]++;
}
console.log(`${a} ${score[0]} 勝 / ${b} ${score[1]} 勝 / 引き分け・時間切れ ${score[2]}（平均 ${Math.round(frames / games / 60)} 秒）`);
