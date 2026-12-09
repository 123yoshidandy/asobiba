// 台の確かめ：簡単なボット（test/helpers.js）で何ゲームか遊び、点の分かれ方と、ボールが止まった回数を出す
// 使い方：npm run physics-bench -w games/pinball [-- 20]（ゲーム数。1ゲームが終わらなければ 6 分で打ち切る）
import { playBot } from '../test/helpers.js';

const games = Number(process.argv[2]) || 10;
const rows = [];
for (let seed = 1; seed <= games; seed++) {
    const game = playBot(seed);
    rows.push({ seed, phase: game.phase, score: game.score, seconds: Math.round(game.tick / 120), rescues: game.stats.rescues, bonus: game.stats.bonus });
}
console.table(rows);
const scores = rows.map(row => row.score).sort((a, b) => a - b);
console.log(`中央値 ${scores[Math.floor(scores.length / 2)]}・最高 ${scores.at(-1)}・終わったゲーム ${rows.filter(row => row.phase === 'over').length}/${games}`);
