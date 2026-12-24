/**
 * CPU 同士を多数回対戦させて、席（強さ）ごとの失点の平均と勝率を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さの並び（easy,normal,strong,random を2〜4つ）] [局数（既定は1）]
 *   例: node scripts/cpu-match.mjs 300 strong,normal,normal,normal
 * 配り方の有利・不利が出ないように、同じ配り方で強さの席を1つずつずらして打つ
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ profiles, seed, rounds = 1 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds });
    for (let steps = 0; !game.isOver() && steps < 5000; steps++) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
    }
    return game;
}

export function runMatches({ games, profiles, seedBase = 1, rounds = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, penalty: Array(count).fill(0), wins: Array(count).fill(0), steps: 0 };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + Math.floor(i / count), rounds });
        if (!game.isOver()) { result.stuck++; continue; }
        result.finished++;
        result.steps += game.commands.length;
        game.players.forEach(p => { result.penalty[(p.id + shift) % count] += p.score; });
        game.winners.forEach(id => { result.wins[(id + shift) % count] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'strong,normal,normal,normal').split(',');
    const rounds = Number(process.argv[4] ?? 1);
    if (profiles.length < 2 || profiles.length > 4 || profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} を2〜4つ指定します`);
    const started = Date.now();
    const r = runMatches({ games, profiles, rounds });
    console.log(`${games}試合（${rounds}局ずつ・${profiles.join(' / ')}）${Date.now() - started}ms 終わった ${r.finished}・進まなくなった ${r.stuck}・手数の平均 ${(r.steps / r.finished).toFixed(1)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）：失点の平均 ${(r.penalty[i] / r.finished).toFixed(2)}・勝率 ${(r.wins[i] / r.finished * 100).toFixed(1)}%`));
}
