// ボットで何ゲームか遊び、列・レベル・得点の分かれ方を見る（ルールの手応えの目安）
//   npm run bot-bench -w games/falling-blocks -- 10
import { playBot } from '../test/helpers.js';

const games = Number(process.argv[2]) || 5;
for (let seed = 1; seed <= games; seed++) {
    const game = playBot(seed, 'marathon', { maxFrames: 60 * 60 * 5 });
    console.log(`seed ${seed}: ${game.phase}  ${game.lines} 列  Lv ${game.level}  ${game.score} 点  ブロック ${game.pieces}  4 列消し ${game.clears[4]}  コンボ最大 ${game.maxCombo}`);
}
