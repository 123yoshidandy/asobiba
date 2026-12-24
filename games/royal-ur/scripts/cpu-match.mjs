/**
 * CPU 同士を多数回対戦させて、勝率を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ] [駒の数（7か4）]
 *   例: node scripts/cpu-match.mjs 400 strong,normal
 * 先手は半分ずつになるように、同じ種で席を入れ替えて打つ
 */

import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ profiles, seed, pieces = 7 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, pieces });
    for (let steps = 0; !game.isOver() && steps < 5000; steps++) {
        if (!runCpuStep(game, PROFILES[profiles[game.current]])) break;
    }
    return game;
}

export function runMatches({ games, profiles, pieces = 7, seedBase = 1 }) {
    const result = { finished: 0, stuck: 0, wins: [0, 0], steps: 0 };
    for (let i = 0; i < games; i++) {
        const swap = i % 2;
        const seated = swap ? [profiles[1], profiles[0]] : profiles;
        const game = playMatch({ profiles: seated, seed: seedBase + Math.floor(i / 2), pieces });
        if (!game.isOver()) { result.stuck++; continue; }
        result.finished++;
        result.steps += game.commands.length;
        result.wins[swap ? 1 - game.winner : game.winner]++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 400);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const pieces = Number(process.argv[4] ?? 7);
    if (profiles.length !== 2 || profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} を2つ指定します`);
    const started = Date.now();
    const r = runMatches({ games, profiles, pieces });
    console.log(`${games}試合（駒${pieces}・${profiles.join(' / ')}）${Date.now() - started}ms 終わった ${r.finished}・手数の平均 ${(r.steps / r.finished).toFixed(1)}`);
    profiles.forEach((p, i) => console.log(`${p}：勝率 ${(r.wins[i] / r.finished * 100).toFixed(1)}%`));
}
