// CPU の強さどうしを対戦させて勝率を出す：npm run cpu-match -- strong normal 200
// 同じ配りを、組を入れ替えて2回ずつ打つ
import Game from '../public/js/game.js';
import { chooseCommand, PROFILES } from '../public/js/cpu-player.js';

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
