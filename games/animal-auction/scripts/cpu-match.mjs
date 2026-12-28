/**
 * CPU どうしを対戦させて、1人目の強さの勝ちの割合を数える。席は1局ごとに回す
 *   node scripts/cpu-match.mjs [局数] [強さ,ほかの強さ] [人数]
 */

import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
function winnersOf(seats, seed) {
    const game = new Game(seats.map((level, i) => ({ name: `P${i}`, isCPU: true })), { seed });
    for (let steps = 0; !game.isOver() && steps < 20000; steps++) {
        if (!runCpuStep(game, game.actors()[0], PROFILES[normalizeLevel(seats[game.actors()[0]])])) break;
    }
    return game.isOver() ? game.winners : null;
}

// 強さを測る道具（scripts/cpu-strength.mjs）から呼ぶ形。同じ配りを人数分、強さの並びを1席ずつずらして打つ
// wins は levels の位置ごと。seedBase は開始番号（1なら最初の配りから）
export function runMatches({ games, levels, seedBase = 1 }) {
    const n = levels.length;
    const wins = Array(n).fill(0);
    let finished = 0;
    let stuck = 0;
    let draws = 0;
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const shift = k % n;
        const winners = winnersOf(levels.map((_, seat) => levels[(seat + shift) % n]), 1000 + Math.floor(k / n));
        if (!winners) {
            stuck++;
            continue;
        }
        finished++;
        if (!winners.length) draws++;
        for (const seat of winners) wins[(seat + shift) % n] += 1 / winners.length;
    }
    return { wins, draws, finished, stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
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
}
