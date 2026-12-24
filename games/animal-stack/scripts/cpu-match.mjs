// CPU どうしを打たせて、勝ち数を出す。使い方: node scripts/cpu-match.mjs [強さA] [強さB] [局数]
import { applyCommand, createGame, settle } from '../public/js/game.js';
import { chooseMove } from '../public/js/cpu-player.js';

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
