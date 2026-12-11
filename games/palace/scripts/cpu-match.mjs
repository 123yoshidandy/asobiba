/**
 * CPU 同士を多数回対戦させて、勝ちの割合・手数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜4つ）]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal,normal,normal
 * 先に出す人の有利・不利がないように、強さの並びを試合ごとに回す
 * 公平なら、勝ちの割合は 1 ÷ 人数
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return { game, steps };
}

// 連番のシードは、強さを回す席の番号と相関しうるので、混ぜてから使う（murmur3 の仕上げ）
function mixSeed(n) {
    n = (n ^ (n >>> 16)) >>> 0;
    n = Math.imul(n, 0x85EBCA6B) >>> 0;
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 0xC2B2AE35) >>> 0;
    return (n ^ (n >>> 16)) >>> 0;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, stalled: 0, steps: [], wins: Array(count).fill(0), left: Array.from({ length: count }, () => []) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const { game, steps } = playMatch({ profiles: seated, seed: mixSeed(seedBase + i) });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        if (game.stalled) result.stalled++;
        result.steps.push(steps);
        game.winners.forEach(seat => { result.wins[slot(seat)]++; });
        game.players.forEach(p => result.left[slot(p.id)].push(game.cardsLeft(p.id)));
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal,normal,normal').split(',');
    const count = profiles.length;
    if (count < 2 || count > 4) throw new Error('強さは2〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const rate = (n, total) => `${(n / Math.max(1, total) * 100).toFixed(1)}%`;
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${count}人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・打ち切り ${r.stalled}`);
    console.log(`1試合の手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    console.log(`公平なら、勝ち ${(100 / count).toFixed(1)}%`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${rate(r.wins[i], r.finished)}・負けたときの残り枚数の平均 ${avg(r.left[i])}`));
    if (r.stuck > 0 || r.stalled > 0 || r.finished === 0) process.exitCode = 1;
}
