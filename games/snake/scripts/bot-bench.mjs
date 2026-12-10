// ボットで何ゲームか遊び、長さ・レベル・得点の分かれ方を見る（ルールの手応えの目安）
//   npm run bot-bench -w games/snake -- 10
import { MODE_IDS } from '../public/js/game.js';
import { playBot } from '../test/helpers.js';

const games = Number(process.argv[2]) || 5;
for (const mode of MODE_IDS) {
    for (let seed = 1; seed <= games; seed++) {
        const game = playBot(seed, mode, 'normal', { maxFrames: 60 * 60 * 5 });
        console.log(`${mode} seed ${seed}: ${game.phase}${game.reason ? `（${game.reason}）` : ''}  長さ ${game.snake.length}  Lv ${game.level}  ${game.score} 点  食べた ${game.eaten}（金 ${game.golds}・実 ${game.shrinks}）`);
    }
}
