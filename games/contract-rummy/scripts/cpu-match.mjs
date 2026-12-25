// CPU どうしを対戦させて、強さの差を測る（席は1局ごとに入れ替える）
//   node scripts/cpu-match.mjs [局数] [強さA] [強さB] [人数]
import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

const [games = '100', a = 'strong', b = 'normal', count = '2'] = process.argv.slice(2);
const n = Number(count);
let wins = 0;
for (let i = 0; i < Number(games); i++) {
    const seatA = i % n;
    const game = new Game(Array.from({ length: n }, (_, s) => ({ name: `p${s}`, isCPU: true })), { seed: 1000 + Math.floor(i / n) });
    while (!game.isOver()) {
        const seat = game.actor();
        if (!runCpuStep(game, seat, PROFILES[seat === seatA ? a : b])) throw new Error('CPU が進みません');
    }
    if (game.winners.includes(seatA)) wins += 1 / game.winners.length;
}
console.log(`${a} 対 ${b}（${n}人・${games}局）：${a} の勝ち ${(100 * wins / Number(games)).toFixed(1)}%（公平なら ${(100 / n).toFixed(1)}%）`);
