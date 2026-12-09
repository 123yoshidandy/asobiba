/**
 * CPU 同士を多数回対戦させて、勝率・取った組の数・手数・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を1〜4つ）] [枚数]
 *   例: node scripts/cpu-match.mjs 300 strong,normal 52
 * 最初の手番はシードで決まる。席による偏りが残らないように、強さの並びも試合ごとに回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, count = 52 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, count });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1, count = 52 }) {
    const size = profiles.length;
    const wins = Array(size).fill(0);
    const result = { finished: 0, stuck: 0, turns: [], pairs: Array.from({ length: size }, () => []), wins };
    for (let i = 0; i < games; i++) {
        const shift = i % size;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % size]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, count });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % size;
        result.finished++;
        result.turns.push(game.turns);
        game.players.forEach(p => result.pairs[slot(p.id)].push(p.pairs));
        game.winners.forEach(id => { wins[slot(id)] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 300);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const count = Number(process.argv[4] ?? 52);
    if (profiles.length < 1 || profiles.length > 4) throw new Error('強さは1〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, count });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const sorted = [...r.turns].sort((a, b) => a - b);
    console.log(`${games}試合（${count}枚・${profiles.length}人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`手数 平均 ${avg(r.turns)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）の勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・組の平均 ${avg(r.pairs[i])}`));
    if (r.stuck > 0) process.exit(1);
}
