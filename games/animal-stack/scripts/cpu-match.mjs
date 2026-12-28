// CPU どうしを打たせて、勝ち数を出す。使い方: node scripts/cpu-match.mjs [強さA] [強さB] [局数]
import { applyCommand, createGame, settle } from '../public/js/game.js';
import { chooseMove } from '../public/js/cpu-player.js';

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
function winnersOf(seats, seed) {
    const game = createGame({ mode: 'two', seed });
    while (!game.over && game.log.length < 40) {
        applyCommand(game, chooseMove(game, seats[game.turn]));
        settle(game);
    }
    return game.over ? [1 - game.over.loser] : [];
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
    const [a = 'strong', b = 'normal', n = '20'] = process.argv.slice(2);
    let wins = 0;
    let draws = 0;
    for (let i = 0; i < Number(n); i++) {
        const game = createGame({ mode: 'two', seed: i + 1 });
        const first = i % 2;       // 先手と後手を交互に
        while (!game.over && game.log.length < 40) {
            applyCommand(game, chooseMove(game, game.turn === first ? a : b));
            settle(game);
        }
        if (!game.over) draws++;
        else if (game.over.loser !== first) wins++;
    }
    console.log(`${a} 対 ${b}：${wins} 勝 ${Number(n) - wins - draws} 敗 ${draws} 分（${n} 局）`);
}
