/**
 * CPU 同士を多数回対戦させて、勝率・点・手数・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を3つ）] [局数（既定は1）]
 *   例: node scripts/cpu-match.mjs 300 strong,normal,normal
 *       node scripts/cpu-match.mjs 300 normal,easy,easy 3
 * 席の有利・不利（叫び始めと配り方）が出ないように、強さの並びを試合ごとに回す
 * 勝ち：1局なら勝った側（地主か、農民2人）。複数局なら、合計点がいちばん多い人
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, rounds = 1 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1, rounds = 1 }) {
    const count = profiles.length;
    const result = {
        finished: 0, stuck: 0, steps: [], wins: Array(count).fill(0), scores: Array.from({ length: count }, () => []),
        landlordGames: Array(count).fill(0), landlordWins: Array(count).fill(0), farmerGames: Array(count).fill(0), farmerWins: Array(count).fill(0),
        rounds: 0, bombs: 0, springs: 0, redeals: 0
    };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const slot = (seat) => (seat + shift) % count;
        const game = playMatch({ profiles: seated, seed: seedBase + i, rounds });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.steps.push(game.commands.length);
        game.players.forEach(p => result.scores[slot(p.id)].push(p.score));
        game.winners.forEach(id => { result.wins[slot(id)] += 1 / game.winners.length; });
        // 局ごとの地主・農民の成績は、ログから数える
        game.events.filter(e => e.type === 'roundEnd').forEach(e => {
            result.rounds++;
            result.bombs += e.bombs;
            if (e.spring) result.springs++;
            e.delta.forEach((d, seat) => {
                const wonRound = d > 0;
                if (seat === e.landlord) {
                    result.landlordGames[slot(seat)]++;
                    if (wonRound) result.landlordWins[slot(seat)]++;
                } else {
                    result.farmerGames[slot(seat)]++;
                    if (wonRound) result.farmerWins[slot(seat)]++;
                }
            });
        });
        result.redeals += game.logs.filter(t => t.includes('配り直し')).length;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 300);
    const profiles = (process.argv[3] ?? 'strong,normal,normal').split(',');
    const rounds = Number(process.argv[4] ?? 1);
    if (profiles.length !== 3) throw new Error('強さは3つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, rounds });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(2);
    const pct = (a, b) => (b === 0 ? '-' : `${(a / b * 100).toFixed(1)}%`);
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${rounds}局ずつ・${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    console.log(`1局あたり：爆弾・ロケット ${(r.bombs / Math.max(1, r.rounds)).toFixed(2)}・春 ${pct(r.springs, r.rounds)}・配り直し ${(r.redeals / Math.max(1, r.rounds)).toFixed(2)}回`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）：勝率 ${pct(r.wins[i], r.finished)}・点の平均 ${avg(r.scores[i])}・地主 ${r.landlordGames[i]}回で勝ち ${pct(r.landlordWins[i], r.landlordGames[i])}・農民 ${r.farmerGames[i]}回で勝ち ${pct(r.farmerWins[i], r.farmerGames[i])}`));
}
