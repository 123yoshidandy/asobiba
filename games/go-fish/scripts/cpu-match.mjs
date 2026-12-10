/**
 * CPU 同士を多数回対戦させて、勝ち（ブックが最多）の割合・ブックの数の平均・手数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜4つ）]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal,normal,normal
 * 手番の順で有利・不利が出ないように、強さの並びを試合ごとに回す
 * 運の要素が大きいので、差は小さい。公平なら、勝ちの割合は 1 ÷ 人数（同じ数なら、みんな勝ち）
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 5000;

export function playMatch({ profiles, seed }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, moves: [], wins: Array(count).fill(0), solo: Array(count).fill(0), cards: Array.from({ length: count }, () => []) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.moves.push(game.commands.length);
        game.winners.forEach(id => { result.wins[slot(id)]++; });
        if (game.winners.length === 1) result.solo[slot(game.winners[0])]++;
        game.players.forEach(p => result.cards[slot(p.id)].push(p.books.length));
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
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(2);
    const rate = (n) => `${(n / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    const sorted = [...r.moves].sort((a, b) => a - b);
    console.log(`${games}試合（${count}人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`手数 平均 ${avg(r.moves)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    console.log(`公平なら、勝ち ${(100 / count).toFixed(1)}%（同じ数なら、みんな勝ち）`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${rate(r.wins[i])}・単独の勝ち ${rate(r.solo[i])}・ブックの数の平均 ${avg(r.cards[i])}`));
    if (r.stuck > 0) process.exitCode = 1;
}
