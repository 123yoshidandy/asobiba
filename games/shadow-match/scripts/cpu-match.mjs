// CPU の強さどうしを、同じ問題で比べる。使い方: npm run cpu-match -w games/shadow-match
import { cpuAnswer } from '../public/js/cpu-player.js';
import { pointsFor, QUESTIONS } from '../public/js/game.js';

const total = (seed, level) => Array.from({ length: QUESTIONS }, (_, i) => cpuAnswer(seed, i, level))
    .reduce((sum, a) => sum + pointsFor(a.right, a.frames), 0);

let failed = false;
for (const [a, b] of [['normal', 'easy'], ['strong', 'normal']]) {
    let wins = 0;
    const games = 300;
    for (let seed = 1; seed <= games; seed++) if (total(seed, a) > total(seed, b)) wins++;
    console.log(`${a} の ${b} への勝率: ${(wins / games * 100).toFixed(1)}%`);
    if (wins / games < 0.6) failed = true;
}
process.exitCode = failed ? 1 : 0;
