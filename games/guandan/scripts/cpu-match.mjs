// CPU の強さどうしを対戦させて勝率を出す：npm run cpu-match -- strong normal 200
// 同じ配りを、組を入れ替えて2回ずつ打つ
import Game from '../public/js/game.js';
import { chooseCommand, PROFILES } from '../public/js/cpu-player.js';

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
function winnersOf(seats, seed) {
    // 4人（向かい合う2人が組）。2つの並びで呼んだときは、組ごとの強さになる
    const game = new Game([0, 1, 2, 3].map(n => ({ name: `P${n + 1}`, isCPU: true })), { seed });
    for (let move = 0; move < 20000 && !game.isOver(); move++) {
        const seat = game.actors()[0];
        game.applyCommand(seat, chooseCommand(game, seat, PROFILES[seats[seat % seats.length]]));
    }
    // game.winners[0] は勝った組。組の2人のうち、並びにある席だけを数える
    return game.isOver() ? [game.winners[0], game.winners[0] + 2].filter(seat => seat < seats.length) : null;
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
    const [a = 'strong', b = 'normal', count = '200'] = process.argv.slice(2);
    let wins = 0;
    for (let i = 0; i < Number(count); i++) {
        const flip = i % 2;
        const players = [0, 1, 2, 3].map(n => ({ name: `P${n + 1}`, isCPU: true }));
        const game = new Game(players, { seed: Math.floor(i / 2) + 1 });
        for (let move = 0; move < 20000 && !game.isOver(); move++) {
            const seat = game.actors()[0];
            game.applyCommand(seat, chooseCommand(game, seat, PROFILES[seat % 2 === flip ? a : b]));
        }
        if (game.winners[0] === flip) wins++;
    }
    console.log(`${a} 対 ${b}：${count}試合で ${a} の勝率 ${(wins / Number(count) * 100).toFixed(1)}%`);
}
