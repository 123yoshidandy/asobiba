/**
 * CPU 同士を多数回対戦させて、勝率・平均持ち点・回数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random）]
 *   例: node scripts/cpu-match.mjs 1000 strong,normal   （つよい 対 ふつう）
 * 席の順で有利・不利が出ないように、試合ごとに席の並びを回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, rounds }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return game;
}

// profiles の席の順は、試合ごとに1つずつ回す（先に手番を行う有利を、全員に均す）
export function runMatches({ games, profiles, seedBase = 1, rounds }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, wins: Array(count).fill(0), totals: Array.from({ length: count }, () => []), rounds: [] };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const order = profiles.map((_, k) => (k + shift) % count); // 席 s に座る profiles の番号
        const game = playMatch({ profiles: order.map(k => profiles[k]), seed: seedBase + i, rounds });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.rounds.push(game.round);
        game.results().forEach(r => result.totals[order[r.seat]].push(r.total));
        game.winners.forEach(seat => { result.wins[order[seat]] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 500);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles });
    const pct = (n) => `${(n / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    const rounds = r.rounds.reduce((s, v) => s + v, 0) / Math.max(1, r.rounds.length);
    console.log(`平均 ${rounds.toFixed(1)} 回で終わる`);
    profiles.forEach((p, i) => {
        const list = r.totals[i];
        const avg = list.reduce((s, v) => s + v, 0) / Math.max(1, list.length);
        console.log(`${i}（${p}）勝率 ${pct(r.wins[i])}・平均持ち点 ${avg.toFixed(0)}`);
    });
}
