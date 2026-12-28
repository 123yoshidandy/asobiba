/**
 * CPU 同士を多数回対戦させて、負け（ドゥラーク）の割合・手数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜4つ）] [on|off（受け流し）]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal,normal,normal
 * 席による有利・不利がないように、強さの並びを試合ごとに回す。公平なら、負けの割合は 1 ÷ 人数。少ないほど強い
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 4000;

export function playMatch({ profiles, seed, transfer = 'off' }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, transfer });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, transfer = 'off', seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, draws: 0, rounds: [], losses: Array(count).fill(0) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, transfer });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.rounds.push(game.rounds);
        if (game.loser === null) result.draws++;
        else result.losses[(game.loser + shift) % count]++;
    }
    // 負けが決まるゲームは、負けなかった人で1局の1勝を分ける。wins は、渡した強さの並びごと（scripts/cpu-strength.mjs が読む形）
    result.wins = result.losses.map(lost => (result.finished - result.draws - lost) / (result.losses.length - 1));
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal,normal').split(',');
    const transfer = process.argv[4] === 'on' ? 'on' : 'off';
    const count = profiles.length;
    if (count < 2 || count > 4) throw new Error('強さは2〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, transfer });
    const sorted = [...r.rounds].sort((a, b) => a - b);
    const avg = r.rounds.reduce((s, v) => s + v, 0) / Math.max(1, r.rounds.length);
    const rate = (n) => `${(n / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（受け流し${transfer === 'on' ? 'あり' : 'なし'}・${count}人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}（引き分け ${r.draws}）・進まなくなった ${r.stuck}`);
    console.log(`攻めの回数 平均 ${avg.toFixed(1)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    console.log(`公平なら、負け ${(100 / count).toFixed(1)}%（少ないほど強い）`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）負け ${rate(r.losses[i])}`));
    if (r.stuck > 0) process.exitCode = 1;
}
