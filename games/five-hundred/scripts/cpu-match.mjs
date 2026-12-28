// CPU どうしの対戦で、組の強さの差を測る。組の席は交代しながら数える
// 使い方: node scripts/cpu-match.mjs [試合数] [席0と2の強さ] [席1と3の強さ]
import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel } from '../public/js/cpu-player.js';

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
const winnersOf = (seats, seed) => {
    // 4人（向かい合う2人が組）。2つの並びで呼んだときは、組ごとの強さになる
    const game = new Game([0, 1, 2, 3].map(s => ({ name: `CPU${s + 1}`, isCPU: true, cpuLevel: normalizeLevel(seats[s % seats.length]) })), { seed });
    for (let step = 0; step < 4000 && !game.isOver(); step++) runCpuStep(game);
    if (!game.isOver()) return null;
    // 組の2人のうち、並びにある席だけを数える
    return game.winners.filter(seat => seat < seats.length);
};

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
        const winners = winnersOf(levels.map((_, seat) => levels[(seat + shift) % n]), 500 + Math.floor(k / n));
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
}
