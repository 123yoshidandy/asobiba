/**
 * CPU の組どうしを多数回対戦させて、勝率を数える
 * 使い方: node scripts/cpu-match.mjs [配りの種の数] [組A] [組B]
 * 席の有利が出ないように、同じ種を、組A が席0・2 のときと席1・3 のときの2回ずつ遊ぶ
 */

import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ profiles, seed, target = 150 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, target });
    for (let i = 0; i < 4000 && !game.isOver(); i++) {
        if (!runCpuStep(game, PROFILES[profiles[game.turn]])) break;
    }
    return game;
}

// games（局数）を渡したときは、その局数になる種の数にする
export function runMatches({ games, seeds, a, b, seedBase = 1, target = 150 }) {
    seeds ??= Math.ceil(games / 2);
    const result = { games: 0, wins: 0, losses: 0, stuck: 0 };
    for (let i = 0; i < seeds; i++) {
        for (const side of [0, 1]) {
            const profiles = [0, 1, 2, 3].map((seat) => (seat % 2 === side ? a : b));
            const game = playMatch({ profiles, seed: seedBase + i, target });
            if (!game.isOver()) { result.stuck++; continue; }
            result.games++;
            result[game.winners.includes(side) ? 'wins' : 'losses']++;
        }
    }
    return { ...result, winsA: result.wins, winsB: result.losses, draws: 0, finished: result.games };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [seeds = 40, a = 'strong', b = 'normal'] = process.argv.slice(2);
    if (!PROFILES[a] || !PROFILES[b]) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ seeds: Number(seeds), a, b });
    console.log(`${a} 対 ${b}：${r.games}試合 ${a} ${r.wins}勝 ${r.losses}敗（勝率 ${(r.wins / Math.max(1, r.games) * 100).toFixed(1)}%）・停止 ${r.stuck}・${Date.now() - started}ms`);
}
