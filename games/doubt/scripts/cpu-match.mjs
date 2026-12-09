/**
 * CPU 同士を多数回対戦させて、勝ちの割合・手数・ダウトの回数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を3〜5つ）] [on|off（ジョーカー）]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal,normal,normal
 * 席による有利・不利がないように、強さの並びを試合ごとに回す。公平なら、勝ちの割合は 1 ÷ 人数
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 6000;

export function playMatch({ profiles, seed, joker = 'on' }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, joker });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, joker = 'on', seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, plays: [], doubts: [], wins: Array(count).fill(0) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, joker });
        if (!game.isOver() || game.winner === null) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.plays.push(game.commands.filter(c => c.command.type === 'play').length);
        result.doubts.push(game.commands.filter(c => c.command.type === 'doubt').length);
        result.wins[(game.winner + shift) % count]++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal,normal,normal').split(',');
    const joker = process.argv[4] === 'off' ? 'off' : 'on';
    const count = profiles.length;
    if (count < 3 || count > 5) throw new Error('強さは3〜5つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, joker });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(2);
    const rate = (n) => `${(n / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    const sorted = [...r.plays].sort((a, b) => a - b);
    console.log(`${games}試合（ジョーカー${joker === 'on' ? 'あり' : 'なし'}・${count}人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`出した回数 平均 ${avg(r.plays)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）・ダウト 平均 ${avg(r.doubts)}回`);
    console.log(`公平なら、勝ち ${(100 / count).toFixed(1)}%`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${rate(r.wins[i])}`));
    if (r.stuck > 0) process.exitCode = 1;
}
