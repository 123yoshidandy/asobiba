/**
 * CPU どうしを多数回対戦させて、勝率を数える
 * 使い方: node scripts/cpu-match.mjs [盤の種の数] [A] [B] [人数]
 * 席と手番の有利が出ないように、同じ種を、A の席を入れ替えて2回ずつ遊ぶ（人数が多いときは、A が1席で残りは B）
 */

import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ profiles, seed, treasures = 'short' }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, treasures });
    for (let i = 0; i < 1000 && !game.isOver(); i++) {
        if (!runCpuStep(game, PROFILES[profiles[game.turn]])) break;
    }
    return game;
}

// games（局数）を渡したときは、その局数になる種の数にする
export function runMatches({ games, seeds, a, b, players = 2, seedBase = 1, treasures = 'short' }) {
    seeds ??= Math.ceil(games / players);
    const result = { games: 0, wins: 0, losses: 0, draws: 0, stuck: 0 };
    for (let i = 0; i < seeds; i++) {
        for (let side = 0; side < players; side++) {
            const profiles = Array.from({ length: players }, (_, seat) => (seat === side ? a : b));
            const game = playMatch({ profiles, seed: seedBase + i, treasures });
            if (!game.isOver()) { result.stuck++; continue; }
            result.games++;
            result[!game.winners.includes(side) ? 'losses' : game.winners.length > 1 ? 'draws' : 'wins']++;
        }
    }
    return { ...result, winsA: result.wins, winsB: result.losses, finished: result.games };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [seeds = 40, a = 'strong', b = 'normal', players = 2] = process.argv.slice(2);
    if (!PROFILES[a] || !PROFILES[b]) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ seeds: Number(seeds), a, b, players: Number(players) });
    console.log(`${a} 対 ${b}：${r.games}試合 ${a} ${r.wins}勝 ${r.losses}敗 ${r.draws}分（勝率 ${(r.wins / Math.max(1, r.games) * 100).toFixed(1)}%）・停止 ${r.stuck}・${Date.now() - started}ms`);
}
