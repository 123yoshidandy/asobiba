/**
 * CPU どうしを対戦させて、1人目の強さの勝ちの割合を数える。席は1局ごとに回す
 *   node scripts/cpu-match.mjs [局数] [強さ,ほかの強さ] [人数]
 */

import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';

const games = Number(process.argv[2] ?? 100);
const [first, rest] = String(process.argv[3] ?? 'strong,normal').split(',').map(normalizeLevel);
const count = Number(process.argv[4] ?? 4);
let wins = 0;
for (let i = 0; i < games; i++) {
    const me = i % count;
    const players = Array.from({ length: count }, (_, seat) => ({ name: `P${seat + 1}`, isCPU: true }));
    const game = new Game(players, { seed: 1000 + i });
    while (!game.isOver()) {
        const seat = game.actors()[0];
        if (!runCpuStep(game, seat, PROFILES[seat === me ? first : rest])) throw new Error(game.lastError);
    }
    if (game.winners.includes(me)) wins += 1 / game.winners.length;
}
console.log(`${first} 対 ${rest}×${count - 1}：${(wins / games * 100).toFixed(1)}%（公平なら ${(100 / count).toFixed(0)}%）`);
