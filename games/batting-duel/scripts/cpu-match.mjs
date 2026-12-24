// CPU 同士の対戦で強さを比べる：node scripts/cpu-match.mjs [回数] [強さA,強さB]
// 打席と投球の両方を CPU が行う。当たりの幅などの決まりは、どちらも「ふつう」にそろえる
import { fileURLToPath } from 'node:url';
import { createGame, step } from '../public/js/game.js';

export function playMatch(a, b, seed, innings = 3) {
    // 先攻・後攻は、seed の偶奇で入れ替える
    const swap = seed % 2 === 1;
    const state = createGame({ level: 'normal', seed, innings });
    state.auto = swap ? [b, a] : [a, b];
    while (state.phase === 'play' && state.frame < 100000) step(state);
    const score = swap ? [state.score[1], state.score[0]] : [...state.score];
    return { phase: state.phase, score };
}

export function runMatches(count, a, b) {
    const wins = [0, 0];
    let draws = 0;
    for (let seed = 1; seed <= count; seed++) {
        const { score } = playMatch(a, b, seed);
        if (score[0] === score[1]) draws++;
        else wins[score[0] > score[1] ? 0 : 1]++;
    }
    return { wins, draws };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const count = Number(process.argv[2]) || 200;
    const [a, b] = (process.argv[3] ?? 'strong,normal').split(',');
    console.log(a, b, runMatches(count, a, b));
}
