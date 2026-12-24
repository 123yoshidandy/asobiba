/**
 * CPU 同士を多数回対戦させて、勝ちの割合を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong を2〜4つ）] [高さ（9・12・15）]
 * 席の有利・不利がないように、同じシードで強さの並びを回す。3人以上は「倒さなかった」が勝ち
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ profiles, seed, height = '12' }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, height });
    for (let steps = 0; !game.isOver() && steps < 500; steps++) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
    }
    return game;
}

export function runMatches({ games, profiles, seedBase = 1, height = '12' }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, commands: 0, draws: 0, wins: Array(count).fill(0), losses: Array(count).fill(0) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + Math.floor(i / count), height });
        if (!game.isOver()) { result.stuck++; continue; }
        result.finished++;
        result.commands += game.commands.length;
        if (game.loser === null) result.draws++;
        else result.losses[(game.loser + shift) % count]++;
        game.winners.forEach(id => { result.wins[(id + shift) % count] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const r = runMatches({ games, profiles, height: process.argv[4] ?? '12' });
    const n = Math.max(1, r.finished);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・手数の平均 ${(r.commands / n).toFixed(0)}・引き分け ${r.draws}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${(r.wins[i] / n * 100).toFixed(1)}%・倒した ${r.losses[i]}`));
    if (r.stuck > 0) process.exitCode = 1;
}
