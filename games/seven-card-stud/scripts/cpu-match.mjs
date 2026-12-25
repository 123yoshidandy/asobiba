/**
 * CPU 同士を多数回対戦させて、最後のチップの平均（1回の対戦での増減）・1位の割合・順位の平均・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜5つ）] [1試合のハンド数（10・20・30）]
 *   例: node scripts/cpu-match.mjs 400 strong,normal,normal,normal 10
 *       node scripts/cpu-match.mjs 600 strong,normal 30
 * 4つ目に razz を渡すと、ラズ（弱い手が勝つ）で対戦する
 * 親の位置や配り方で有利・不利が出ないように、強さの並びを試合ごとに回す
 * ポーカーは運の影響が大きいので、チップの増減は「平均 ± 標準誤差」で出す。差が標準誤差の2倍より大きければ、意味のある差
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 5000;

export function playMatch({ profiles, seed, hands = 10, razz = false }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, hands, razz });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1, hands = 10, razz = false }) {
    const count = profiles.length;
    const result = {
        finished: 0, stuck: 0, steps: [], handsPlayed: [], knockouts: 0,
        wins: Array(count).fill(0), ranks: Array.from({ length: count }, () => []), chips: Array.from({ length: count }, () => [])
    };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, hands, razz });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.steps.push(game.commands.length);
        result.handsPlayed.push(game.handNo);
        if (game.players.some(p => p.status === 'out')) result.knockouts++;
        const total = game.players.reduce((sum, p) => sum + p.chips, 0);
        if (total !== game.players.length * 1000) throw new Error(`チップの合計が合いません（${total}）`);
        game.ranking().forEach(({ seat, rank, chips }) => {
            result.ranks[slot(seat)].push(rank);
            result.chips[slot(seat)].push(chips - 1000);
            if (rank === 1) result.wins[slot(seat)]++;
        });
    }
    return result;
}

export const mean = (list) => list.reduce((s, v) => s + v, 0) / Math.max(1, list.length);
export const stderr = (list) => {
    const m = mean(list);
    return Math.sqrt(list.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, list.length - 1) / Math.max(1, list.length));
};

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 300);
    const profiles = (process.argv[3] ?? 'normal,normal,normal,normal').split(',');
    const hands = Number(process.argv[4] ?? 10);
    const count = profiles.length;
    if (count < 2 || count > 5) throw new Error('強さは2〜5つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, hands, razz: process.argv[5] === 'razz' });
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${count}人：${profiles.join(' / ')}・${hands}ハンド）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・チップが尽きた人がいた試合 ${(r.knockouts / Math.max(1, r.finished) * 100).toFixed(1)}%`);
    console.log(`手数 平均 ${mean(r.steps).toFixed(1)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）・ハンド数 平均 ${mean(r.handsPlayed).toFixed(1)}`);
    const pct = (n) => (n / Math.max(1, r.finished) * 100).toFixed(1);
    profiles.forEach((p, i) => {
        console.log(`${i + 1}番目（${p}）チップの増減 ${mean(r.chips[i]).toFixed(1)} ± ${stderr(r.chips[i]).toFixed(1)}・1位 ${pct(r.wins[i])}%・順位の平均 ${mean(r.ranks[i]).toFixed(2)}`);
    });
}
