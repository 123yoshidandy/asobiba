/**
 * CPU 同士を多数回対戦させて、1位の割合・順位の平均・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を3つか4つ）] [joker] [tunnel]
 *   例: node scripts/cpu-match.mjs 400 strong,normal,normal,normal
 *       node scripts/cpu-match.mjs 400 strong,normal,normal joker tunnel
 * 始める人と配られる枚数は席で変わるので、席による有利・不利がないように、強さの並びを試合ごとに回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 2000;

export function playMatch({ profiles, seed, joker = false, tunnel = false }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, joker, tunnel });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1, joker = false, tunnel = false }) {
    const count = profiles.length;
    const result = {
        finished: 0, stuck: 0, steps: [],
        wins: Array(count).fill(0), ranks: Array.from({ length: count }, () => []), outs: Array(count).fill(0)
    };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, joker, tunnel });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.steps.push(game.commands.length);
        game.players.forEach(p => {
            result.ranks[slot(p.id)].push(p.rank);
            if (p.rank === 1) result.wins[slot(p.id)]++;
            if (p.status === 'out') result.outs[slot(p.id)]++;
        });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 400);
    const profiles = (process.argv[3] ?? 'normal,normal,normal,normal').split(',');
    const flags = process.argv.slice(4);
    const joker = flags.includes('joker');
    const tunnel = flags.includes('tunnel');
    const count = profiles.length;
    if (count < 3 || count > 4) throw new Error('強さは3つか4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, joker, tunnel });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(2);
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${count}人：${profiles.join(' / ')}${joker ? '・ジョーカーあり' : ''}${tunnel ? '・トンネルあり' : ''}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    const pct = (n) => (n / Math.max(1, r.finished) * 100).toFixed(1);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）1位 ${pct(r.wins[i])}%・順位の平均 ${avg(r.ranks[i])}・脱落 ${pct(r.outs[i])}%`));
}
