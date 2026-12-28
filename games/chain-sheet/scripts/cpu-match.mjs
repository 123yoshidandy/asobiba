// CPU 同士の対戦と、1人遊びの平均点：node scripts/cpu-match.mjs [局数] [強さA] [強さB]
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
function winnersOf(seats, seed) {
    const game = new Game(seats.map((level, i) => ({ name: `P${i}`, isCPU: true })), { seed });
    for (let steps = 0; !game.isOver(); steps++) {
        if (steps > 2000 || !runCpuStep(game, seats[game.actor()])) return null;
    }
    const scores = seats.map((_, seat) => game.score(seat));
    const best = Math.max(...scores);
    const top = scores.flatMap((score, seat) => (score === best ? [seat] : []));
    return top.length === seats.length ? [] : top;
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
}
