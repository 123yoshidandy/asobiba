/**
 * CPU 同士を多数回対戦させて、強さごとの勝率とチップの増え方を数える
 * 使い方: node scripts/cpu-match.mjs [卓の数] [席ごとの強さ（easy,normal,strong,random を1〜5個）] [ラウンド数]
 *   例: node scripts/cpu-match.mjs 2000 normal,strong 20
 *       node scripts/cpu-match.mjs 4000 easy,normal,strong 20
 * 勝率：卓ごとに、最後のチップがいちばん多い席が勝ち（同じ額は、勝ちを等分する）。席が1つだけの卓は、初めより増えたら勝ち
 * 還元率：賭けた額に対する戻り（100% を超えれば増える。基本戦略でも、長い目では 97% ほど）
 * 席を毎卓で回して、席による差が出ないようにする
 * 運の要素が大きいので、差を見るには、数千卓が要る
 */

import Game, { START_CHIPS } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 100000;

// 1卓：profiles の席が、rounds ラウンドを続ける。進まなくなったら stuck
export function playTable({ profiles, seed, rounds, startChips = START_CHIPS }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds, startChips });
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
export function runTables({ tables, profiles, rounds, seedBase = 1, startChips = START_CHIPS }) {
    const count = profiles.length;
    const result = {
        finished: 0, stuck: 0,
        wins: Array(count).fill(0), net: Array(count).fill(0), wagered: Array(count).fill(0)
    };
    for (let i = 0; i < tables; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playTable({ profiles: seated, seed: seedBase + i, rounds, startChips });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        game.players.forEach(p => {
            const slot = (p.id + shift) % count;
            result.net[slot] += p.chips - startChips;
            result.wagered[slot] += game.wagered[p.id];
            if (game.winners.includes(p.id)) result.wins[slot] += 1 / game.winners.length;
        });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const tables = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'easy,normal,strong').split(',');
    const rounds = Number(process.argv[4] ?? 20);
    if (profiles.length < 1 || profiles.length > 5) throw new Error('強さは1〜5個指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runTables({ tables, profiles, rounds });
    console.log(`${tables}卓×${rounds}ラウンド（${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    profiles.forEach((p, i) => {
        const rtp = 1 + r.net[i] / Math.max(1, r.wagered[i]);
        const mean = r.net[i] / Math.max(1, r.finished);
        console.log(`${i + 1}番目（${p}）勝率 ${(100 * r.wins[i] / Math.max(1, r.finished)).toFixed(1)}%・還元率 ${(rtp * 100).toFixed(2)}%・1卓あたりのチップの増減 ${mean.toFixed(0)}`);
    });
    // 進まなくなった卓があれば、失敗にする
    if (r.stuck > 0) process.exitCode = 1;
}
