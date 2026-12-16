/**
 * CPU 同士を多数回対戦させて、勝率・点・手数・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜5つ）] [目標の点（50・100・200）]
 *   例: node scripts/cpu-match.mjs 300 strong,normal
 *       node scripts/cpu-match.mjs 300 strong,normal,normal 100
 *       node scripts/cpu-match.mjs 300 normal,easy 50
 * 配る順と先に動く人で席の有利・不利が出ないように、強さの並びを試合ごとに入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 40000;

export function playMatch({ profiles, seed, target }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, target });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1, target }) {
    const count = profiles.length;
    const wins = Array(count).fill(0);
    const result = { finished: 0, stuck: 0, steps: [], hands: [], scores: Array.from({ length: count }, () => []), wins };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, target });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.steps.push(game.commands.length);
        result.hands.push(game.round);
        game.players.forEach(p => result.scores[slot(p.id)].push(p.score));
        game.winners.forEach(id => { wins[slot(id)] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 300);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const target = Number(process.argv[4] ?? 100);
    const count = profiles.length;
    if (count < 2 || count > 5) throw new Error('強さは2〜5つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, target });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${profiles.join(' / ')}・${target}点）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）・ラウンド数 平均 ${avg(r.hands)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）の勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・点の平均 ${avg(r.scores[i])}`));
    console.log(`公平なら ${(100 / count).toFixed(1)}%`);
}
