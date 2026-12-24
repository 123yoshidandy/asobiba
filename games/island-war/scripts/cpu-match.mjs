/**
 * CPU 同士を多数回対戦させて、勝ちの割合を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong を2〜5つ）] [勝ち方（short・long）]
 * 席の有利・不利がないように、同じシードで強さの並びを回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ profiles, seed, rule = 'short' }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rule });
    for (let steps = 0; !game.isOver() && steps < 20000; steps++) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
    }
    return game;
}

export function runMatches({ games, profiles, seedBase = 1, rule = 'short' }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, commands: 0, rounds: 0, limit: 0, wins: Array(count).fill(0) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + Math.floor(i / count), rule });
        if (!game.isOver()) { result.stuck++; continue; }
        result.finished++;
        result.commands += game.commands.length;
        result.rounds += game.round;
        if (game.reason === 'limit') result.limit++;
        game.winners.forEach(id => { result.wins[(id + shift) % count] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const r = runMatches({ games, profiles, rule: process.argv[4] ?? 'short' });
    const n = Math.max(1, r.finished);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・手数の平均 ${(r.commands / n).toFixed(0)}・巡の平均 ${(r.rounds / n).toFixed(1)}・上限で終了 ${(r.limit / n * 100).toFixed(0)}%`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${(r.wins[i] / n * 100).toFixed(1)}%`));
    if (r.stuck > 0) process.exitCode = 1;
}
