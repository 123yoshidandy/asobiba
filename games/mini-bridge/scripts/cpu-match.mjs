/**
 * CPU の組どうしを多数回対戦させて、勝率を数える
 * 使い方: node scripts/cpu-match.mjs [配りの種の数] [組A] [組B] [回数（4・8）]
 *   例: node scripts/cpu-match.mjs 60 strong normal
 * 配りの有利・不利が出ないように、同じ種を、組A が席0・2 のときと席1・3 のときの2回ずつ遊ぶ
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ profiles, seed, deals = 4 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, deals });
    for (let i = 0; i < 2000 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
    }
    return game;
}

// games（局数）を渡したときは、その局数になる種の数にする
export function runMatches({ games, seeds, a, b, deals = 4, seedBase = 1 }) {
    seeds ??= Math.ceil(games / 2);
    const result = { games: 0, wins: 0, losses: 0, draws: 0, stuck: 0 };
    for (let i = 0; i < seeds; i++) {
        for (const side of [0, 1]) {
            const profiles = [0, 1, 2, 3].map(seat => (seat % 2 === side ? a : b));
            const game = playMatch({ profiles, seed: seedBase + i, deals });
            if (!game.isOver()) { result.stuck++; continue; }
            result.games++;
            const diff = game.scores[side] - game.scores[1 - side];
            result[diff > 0 ? 'wins' : diff < 0 ? 'losses' : 'draws']++;
        }
    }
    return { ...result, winsA: result.wins, winsB: result.losses, finished: result.games };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [seeds = 40, a = 'strong', b = 'normal', deals = 4] = process.argv.slice(2);
    if (!PROFILES[a] || !PROFILES[b]) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ seeds: Number(seeds), a, b, deals: Number(deals) });
    console.log(`${a} 対 ${b}：${r.games}試合 ${a} ${r.wins}勝 ${r.losses}敗 ${r.draws}分（勝率 ${(r.wins / Math.max(1, r.games) * 100).toFixed(1)}%）・停止 ${r.stuck}・${Date.now() - started}ms`);
}
