/**
 * CPU 同士を多数回対戦させて、勝ちの割合・手数を数える（交代制。2人以上）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さをカンマで区切る（easy,normal,strong,random）。2〜4つ]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal
 * 席による有利・不利（先に番が回る）が出ないように、強さの並びを試合ごとに回して入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 5000;

export function playMatch({ profiles, seed }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える。同点の勝ちは 1/勝者の数 ずつ数える
export function runMatches({ games, profiles, seedBase = 1 }) {
    const n = profiles.length;
    const result = { finished: 0, stuck: 0, guesses: [], wins: profiles.map(() => 0), shared: 0, bests: profiles.map(() => 0), early: 0 };
    for (let i = 0; i < games; i++) {
        const shift = i % n;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % n]);
        const game = playMatch({ profiles: seated, seed: seedBase + i });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat - shift + n) % n;
        result.finished++;
        result.guesses.push(game.guesses);
        if (game.reason === 'deck') result.early++;
        if (game.winners.length > 1) result.shared++;
        game.winners.forEach(seat => { result.wins[slot(seat)] += 1 / game.winners.length; });
        game.players.forEach(p => { result.bests[slot(p.id)] += p.best; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.length < 2 || profiles.length > 4) throw new Error('強さは2〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles });
    const rate = (v) => `${(v / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    const sorted = [...r.guesses].sort((a, b) => a - b);
    console.log(`${games}試合（${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`めくった回数 平均 ${(r.guesses.reduce((s, v) => s + v, 0) / Math.max(1, r.finished)).toFixed(1)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）・山札が尽きて終わった ${rate(r.early)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${rate(r.wins[i])}・最高の連続の平均 ${(r.bests[i] / Math.max(1, r.finished)).toFixed(2)}`));
    console.log(`同点で勝ちを分けた ${rate(r.shared)}`);
    if (r.stuck > 0) process.exitCode = 1;
}
