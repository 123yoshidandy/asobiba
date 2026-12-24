/**
 * CPU の強さどうしで勝率を測る：node games/light-order/scripts/cpu-match.mjs
 */
import { planCpu } from '../public/js/cpu-player.js';

const GAMES = 2000;
for (const [a, b] of [['strong', 'normal'], ['normal', 'easy']]) {
    let wins = 0;
    let draws = 0;
    for (let seed = 1; seed <= GAMES; seed++) {
        const players = seed % 2 ? [a, b] : [b, a];
        const lives = [2, 2];
        const seq = [0, 1, 2];
        let turns = 0;
        while (lives[0] > 0 && lives[1] > 0 && seq.length < 24) {
            const plan = planCpu({ seed, turns, level: players[turns % 2], panels: 4 }, seq);
            if (plan.miss) lives[turns % 2]--;
            else seq.push(plan.taps[plan.taps.length - 1]);
            turns++;
        }
        if (lives[0] > 0 && lives[1] > 0) draws++;
        else if (players[lives[0] > 0 ? 0 : 1] === a) wins++;
    }
    console.log(`${a} vs ${b}: ${(wins / GAMES * 100).toFixed(1)}% 勝ち・引き分け ${(draws / GAMES * 100).toFixed(1)}%`);
}
