// CPU どうしを対局させて、強さの差を測る。使い方: node scripts/cpu-match.mjs [局数] [強さ,強さ,…]
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
function winnersOf(seats, seed) {
    const game = new Game(seats.map((level, i) => ({ name: `P${i}`, isCPU: true })), { seed });
    for (let steps = 0; !game.isOver() && steps < 20000; steps++) {
        if (!runCpuStep(game, game.actors()[0], seats[game.actors()[0]])) break;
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
        const winners = winnersOf(levels.map((_, seat) => levels[(seat + shift) % n]), 1 + Math.floor(k / n));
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
    const levels = (process.argv[3] ?? 'strong,normal,normal,normal').split(',');
    const n = levels.length;
    const wins = Array(n).fill(0);
    const total = Array(n).fill(0);
    let commands = 0;
    for (let seed = 1; seed <= games; seed++) {
        const shift = seed % n;
        const seatLevel = levels.map((_, seat) => (seat + shift) % n);
        const game = new Game(levels.map((_, i) => ({ name: `P${i}`, isCPU: true })), { seed });
        while (!game.isOver()) runCpuStep(game, game.actors()[0], levels[seatLevel[game.actors()[0]]]);
        commands += game.commands.length;
        seatLevel.forEach((who, seat) => {
            total[who] += game.scores[seat];
            if (game.winners.includes(seat)) wins[who] += 1 / game.winners.length;
        });
    }
    console.log(`${games}局、1局 ${Math.round(commands / games)}手`);
    levels.forEach((level, i) => console.log(`${i + 1} ${level}: 勝率 ${(wins[i] / games * 100).toFixed(1)}% 平均 ${(total[i] / games).toFixed(0)}点`));
}
