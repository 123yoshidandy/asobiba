// CPU の強さどうしを、同じ問題で比べる。使い方: npm run cpu-match -w games/shadow-match
import { cpuAnswer } from '../public/js/cpu-player.js';
import { pointsFor, QUESTIONS } from '../public/js/game.js';

const total = (seed, level) => Array.from({ length: QUESTIONS }, (_, i) => cpuAnswer(seed, i, level))
    .reduce((sum, a) => sum + pointsFor(a.right, a.frames), 0);

// 強さを測る道具（scripts/cpu-strength.mjs）から呼ぶ形。全員が同じ問題を解き、点の多い席が勝ち（問題の番号は1局ごとに進む）
// wins は levels の位置ごと。seedBase は開始番号
export function runMatches({ games, levels, seedBase = 1 }) {
    const wins = levels.map(() => 0);
    let draws = 0;
    for (let i = 0; i < games; i++) {
        const scores = levels.map(level => total(seedBase + i, level));
        const best = Math.max(...scores);
        const top = scores.flatMap((score, seat) => (score === best ? [seat] : []));
        if (top.length === levels.length) draws++;
        else for (const seat of top) wins[seat] += 1 / top.length;
    }
    return { wins, draws, finished: games, stuck: 0 };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    let failed = false;
    for (const [a, b] of [['normal', 'easy'], ['strong', 'normal']]) {
        let wins = 0;
        const games = 300;
        for (let seed = 1; seed <= games; seed++) if (total(seed, a) > total(seed, b)) wins++;
        console.log(`${a} の ${b} への勝率: ${(wins / games * 100).toFixed(1)}%`);
        if (wins / games < 0.6) failed = true;
    }
    process.exitCode = failed ? 1 : 0;
}
