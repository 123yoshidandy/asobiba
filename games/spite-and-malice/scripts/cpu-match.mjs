/**
 * CPU 同士を多数回対戦させて、勝ちの割合・手数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2つ）] [個人の山札の枚数（10 か 20）]
 *   例: node scripts/cpu-match.mjs 1000 strong,normal 20
 * 先に出す人の有利・不利がないように、強さの並びを試合ごとに入れ替える。乱数はシード付き（試合ごとにシードを変える）
 * 勝ちは、個人の山札を先に出し切った人（決着がつかずに終わった試合は、山札が少ない人。同じなら引き分け）
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, stock = 20 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, stock });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return { game, steps };
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, stock = 20, seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, stalled: 0, steps: [], wins: Array(count).fill(0), draws: 0, left: Array.from({ length: count }, () => []) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const { game, steps } = playMatch({ profiles: seated, seed: seedBase + i, stock });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        if (game.stalled) result.stalled++;
        result.steps.push(steps);
        if (game.winners.length === count) result.draws++;
        else game.winners.forEach(seat => { result.wins[slot(seat)]++; });
        game.players.forEach(p => result.left[slot(p.id)].push(p.stock.length));
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const stock = Number(process.argv[4] ?? 20) === 10 ? 10 : 20;
    if (profiles.length !== 2) throw new Error('強さは2つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, stock });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const rate = (n, total) => `${(n / Math.max(1, total) * 100).toFixed(1)}%`;
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（個人の山札${stock}枚：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・決着がつかずに終わった ${r.stalled}・引き分け ${r.draws}`);
    console.log(`1試合の手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    console.log('公平なら、勝ち 50.0%');
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${rate(r.wins[i], r.finished)}・終了時の個人の山札の平均 ${avg(r.left[i])}枚`));
    if (r.stuck > 0 || r.finished === 0) process.exitCode = 1;
}
