// CPU どうしの対戦で、強さの差を測る。席は交代しながら数える
// 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [盤] [人数]
import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel } from '../public/js/cpu-player.js';
import { BOARD_IDS } from '../public/js/boards.js';

const [games = '50', a = 'strong', b = 'normal', board = '', count = '2'] = process.argv.slice(2);
const levels = [a, b].map(normalizeLevel);
const score = { a: 0, b: 0, draw: 0 };
for (let i = 0; i < Number(games); i++) {
    const seats = Array.from({ length: Number(count) }, (_, k) => (k + i) % 2);
    const game = new Game(seats.map((s, k) => ({ name: `CPU${k + 1}`, isCPU: true, cpuLevel: levels[s] })),
        { seed: 1000 + i, board: board || BOARD_IDS[Math.floor(i / 2) % BOARD_IDS.length] });
    for (let step = 0; step < 200 && !game.isOver(); step++) runCpuStep(game);
    if (!game.isOver()) throw new Error(`${i} 局目が終わりません`);
    const sides = new Set(game.winners.map(w => seats[w]));
    if (sides.size !== 1) score.draw++;
    else score[[...sides][0] === 0 ? 'a' : 'b']++;
}
console.log(`${a} ${score.a} 勝、${b} ${score.b} 勝、引き分け ${score.draw}（${games} 局）`);
