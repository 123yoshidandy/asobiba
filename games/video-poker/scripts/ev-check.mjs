// ヒントの期待値の確かめ：配った手札ごとに、数え上げの期待値（hint.js）と、見えていない札からの無作為な引き換え（モンテカルロ）の平均を比べる
// 使い方：node scripts/ev-check.mjs [手札の数（既定 30）] [1つの残し方あたりの試行（既定 4000）]
// 期待値の差が標準誤差の何倍かを出す。数え上げが正しければ、ほぼ 3 倍以内に収まる
import { createGame, applyCommand, evaluateHand, payout, mixSeed } from '../public/js/game.js';
import { holdValues } from '../public/js/hint.js';
import { createRandom, shuffle } from '../public/js/random.js';

const hands = Number(process.argv[2]) || 30;
const trials = Number(process.argv[3]) || 4000;
const BET = 1;
let worst = 0;
let checked = 0;
for (let i = 0; i < hands; i++) {
    const game = createGame({ seed: mixSeed(2026, i) });
    applyCommand(game, { type: 'deal', bet: BET });
    const table = holdValues(game.cards, BET, game.paytable);
    const random = createRandom(mixSeed(7, i));
    // 一番よい残し方と、一番悪い残し方の両方を確かめる
    for (const row of [table[0], table[table.length - 1]]) {
        const pool = Array.from({ length: 52 }, (_, c) => c).filter(c => !game.cards.includes(c));
        let sum = 0;
        let sumSq = 0;
        for (let t = 0; t < trials; t++) {
            const drawn = shuffle(pool.slice(), random);
            let next = 0;
            const cards = game.cards.map((card, idx) => (row.holds.includes(idx) ? card : drawn[next++]));
            const win = payout(evaluateHand(cards), BET, game.paytable);
            sum += win;
            sumSq += win * win;
        }
        const mean = sum / trials;
        const se = Math.sqrt(Math.max(1e-9, sumSq / trials - mean * mean) / trials);
        const z = Math.abs(mean - row.ev) / se;
        worst = Math.max(worst, z);
        checked++;
    }
}
console.log(`${checked} 通りを確かめた。最大のずれ：標準誤差の ${worst.toFixed(2)} 倍（試行 ${trials}・手札 ${hands}）`);
process.exit(worst > 4.5 ? 1 : 0);
