// CPU 同士の対戦で強さを比べる：node scripts/cpu-match.mjs [回数] [強さA,強さB]
import { fileURLToPath } from 'node:url';
import { createGame, moveBall, launch, pointsOf, SPOTS } from '../public/js/game.js';
import { cpuShot } from '../public/js/cpu-player.js';

export function playSolo(level, seed) {
    const state = createGame({ level: 'normal', seed });
    let score = 0;
    for (state.shot = 0; state.shot < SPOTS.length; state.shot++) {
        const { power, aim } = cpuShot(state, level);
        const ball = launch(state.shot, power, aim);
        while (!ball.done && !ball.made) moveBall(ball);
        score += pointsOf(ball, state.shot);
    }
    return score;
}

// (局数, a, b) のほかに、{ games, a, b, seedBase } でも呼べる（scripts/cpu-strength.mjs が使う）
export function runMatches({ games, a, b, seedBase = 1 }, ...rest) {
    if (typeof arguments[0] === 'number') return series(arguments[0], ...rest);
    const r = series(games, a, b, seedBase - 1);
    return { winsA: r.wins[0], winsB: r.wins[1], draws: r.draws };
}

function series(count, a, b, from = 0) {
    const wins = [0, 0];
    let draws = 0;
    for (let seed = from + 1; seed <= from + count; seed++) {
        const first = playSolo(a, seed);
        const second = playSolo(b, seed + 100000);
        if (first === second) draws++;
        else wins[first > second ? 0 : 1]++;
    }
    return { wins, draws };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const count = Number(process.argv[2]) || 200;
    const [a, b] = (process.argv[3] ?? 'strong,normal').split(',');
    console.log(a, b, runMatches(count, a, b));
}
