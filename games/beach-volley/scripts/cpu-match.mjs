/**
 * CPU どうしを対戦させて、勝ちの数を数える。席は1試合ごとに入れ替える
 *   node scripts/cpu-match.mjs [試合数] [強さ,強さ]
 */

import { fileURLToPath } from 'node:url';
import * as game from '../public/js/game.js';
import { cpuStep, normalizeLevel } from '../public/js/cpu-player.js';

// scripts/cpu-strength.mjs が使う。1局ごとに席を入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const levels = swap ? [b, a] : [a, b];
        const state = game.createGame({ seed, two: true });
        const mind = [0, 1].map(seat => ({ plan: null, rng: seed * 7 + seat }));
        while (state.phase === 'play' && state.frame < 200000) {
            for (const seat of [0, 1]) {
                Object.assign(state, { level: levels[seat], plan: mind[seat].plan, cpuRng: mind[seat].rng });
                cpuStep(state, seat, (command) => game.applyCommand(state, command, null, seat));
                mind[seat] = { plan: state.plan, rng: state.cpuRng };
            }
            state.plan = null;
            game.step(state);
        }
        if (state.phase === 'play') { r.stuck++; continue; }
        if (state.winner === null) r.draws++;
        else if ((state.winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const games = Number(process.argv[2] ?? 100);
    const pair = String(process.argv[3] ?? 'strong,normal').split(',').map(normalizeLevel);
    let won = 0;
    let frames = 0;
    for (let i = 0; i < games; i++) {
        const swap = i % 2;
        const levels = swap ? [pair[1], pair[0]] : pair;
        const state = game.createGame({ seed: 1000 + i, two: true });
        const mind = [0, 1].map(seat => ({ plan: null, rng: (1000 + i) * 7 + seat }));
        while (state.phase === 'play' && state.frame < 200000) {
            for (const seat of [0, 1]) {
                Object.assign(state, { level: levels[seat], plan: mind[seat].plan, cpuRng: mind[seat].rng });
                cpuStep(state, seat, (command) => game.applyCommand(state, command, null, seat));
                mind[seat] = { plan: state.plan, rng: state.cpuRng };
            }
            state.plan = null;
            game.step(state);
        }
        if (state.winner === swap) won++;
        frames += state.frame;
    }
    console.log(`${pair[0]} 対 ${pair[1]}：${won}/${games} 勝ち（平均 ${(frames / games / game.FPS).toFixed(0)} 秒）`);
}
