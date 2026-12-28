/**
 * CPU どうしを多数回対戦させて、勝率を数える
 * 使い方: node scripts/cpu-match.mjs [配りの種の数] [強さA] [強さB]
 *   同じ種で、先に探す側を入れ替えて2回ずつ遊ぶ
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ profiles, seed, first = 0, difficulty }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, first, difficulty });
    for (let i = 0; i < 2000 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
    }
    return game;
}

// games（局数）を渡したときは、その局数になる種の数にする
export function runMatches({ games, seeds, a, b, seedBase = 1 }) {
    seeds ??= Math.ceil(games / 2);
    const result = { games: 0, wins: 0, losses: 0, draws: 0, stuck: 0, turns: [] };
    for (let i = 0; i < seeds; i++) {
        for (const first of [0, 1]) {
            const game = playMatch({ profiles: [a, b], seed: seedBase + i * 2 + first, first });
            if (!game.isOver()) { result.stuck++; continue; }
            result.games++;
            result[game.winners.length > 1 ? 'draws' : game.winners[0] === 0 ? 'wins' : 'losses']++;
            result.turns.push(game.results.find(r => r.searcher === 0).turns);
        }
    }
    return { ...result, winsA: result.wins, winsB: result.losses, finished: result.games };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [seeds = 100, a = 'strong', b = 'normal'] = process.argv.slice(2);
    if (!PROFILES[a] || !PROFILES[b]) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const r = runMatches({ seeds: Number(seeds), a, b });
    const avg = r.turns.reduce((s, v) => s + v, 0) / Math.max(1, r.turns.length);
    console.log(`${a} 対 ${b}：${r.games}試合 ${a} ${r.wins}勝 ${r.losses}敗 ${r.draws}分（勝率 ${(r.wins / Math.max(1, r.games) * 100).toFixed(1)}%）・${a}が探した手数の平均 ${avg.toFixed(1)}・停止 ${r.stuck}`);
}
