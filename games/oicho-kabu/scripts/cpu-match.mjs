/**
 * CPU 同士を多数回対戦させて、強さごとのポイントの増え方を数える
 * 使い方: node scripts/cpu-match.mjs [卓の数] [席ごとの強さ（easy,normal,strong,random を2〜6個）] [ラウンド数]
 *   例: node scripts/cpu-match.mjs 2000 easy,normal,strong,strong 40
 * 1ラウンドは、親と子が1対1で勝負し、ポイントを動かす（合計は0）。強さごとに「1ラウンドあたりのポイントの増減」を比べる
 * 席を毎卓で回して、席（親になる順）による差が出ないようにする。ラウンド数は、人数の倍数にすると、親の回数がそろう
 * 運の要素が大きいので、差を見るには、数万ラウンドが要る
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 100000;

// 1卓：profiles の席が、rounds ラウンドを続ける。進まなくなったら終わらない
export function playTable({ profiles, seed, rounds }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds });
    game.quiet = true;
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runTables({ tables, profiles, rounds, seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, net: Array(count).fill(0), nets: Array.from({ length: count }, () => []) };
    for (let i = 0; i < tables; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playTable({ profiles: seated, seed: seedBase + i, rounds });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        game.players.forEach(p => {
            const slot = (p.id + shift) % count;
            result.net[slot] += p.total;
            result.nets[slot].push(p.total);
        });
    }
    return result;
}

// scripts/cpu-strength.mjs が使う。40回の勝負を1局として、1局ごとに席を入れ替え、持ち点の多い方を勝ちにする
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const game = playTable({ profiles: swap ? [b, a] : [a, b], seed, rounds: 40 });
        if (!game.isOver()) { r.stuck++; continue; }
        const [first, second] = game.players.map(p => p.total);
        const margin = swap ? second - first : first - second;
        if (margin > 0) r.winsA++;
        else if (margin < 0) r.winsB++;
        else r.draws++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const tables = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'easy,normal,strong').split(',');
    const rounds = Number(process.argv[4] ?? 40);
    if (profiles.length < 2 || profiles.length > 6) throw new Error('強さは2〜6個指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runTables({ tables, profiles, rounds });
    console.log(`${tables}卓×${rounds}ラウンド（${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    profiles.forEach((p, i) => {
        const mean = r.net[i] / Math.max(1, r.finished);
        const sd = Math.sqrt(r.nets[i].reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, r.finished - 1));
        const se = sd / Math.sqrt(Math.max(1, r.finished));
        console.log(`${i + 1}番目（${p}）1ラウンドあたり ${(mean / rounds).toFixed(4)}（±${(se / rounds).toFixed(4)}）・1卓あたりの増減 ${mean.toFixed(2)}`);
    });
}
