/**
 * CPU 同士を多数回対戦させて、強さごとの勝率（最後に持ち点がいちばん多かった割合）を数える
 * 使い方: node scripts/cpu-match.mjs [卓の数] [席ごとの強さ（easy,normal,strong,random を2〜5個）] [ラウンド数]
 *   例: node scripts/cpu-match.mjs 2000 easy,normal,strong 20
 * 運の要素が大きい（どの賭けも期待値は同じ）ので、差は賭け方（持ち点の使い方・順位を見た守りと攻め）だけに出る
 * 席を毎卓で回して、席による差が出ないようにする。同点の1位は、1位の数で割って数える
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 100000;

// 1卓：profiles の席が、rounds ラウンドを続ける。進まなくなったら終わっていないゲームを返す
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
    const result = { finished: 0, stuck: 0, wins: Array(count).fill(0), chips: Array(count).fill(0), broke: Array(count).fill(0) };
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
            if (game.winners.includes(p.id)) result.wins[slot] += 1 / game.winners.length;
            result.chips[slot] += p.chips;
            if (p.chips < 5) result.broke[slot]++;
        });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const tables = Number(process.argv[2] ?? 500);
    const profiles = (process.argv[3] ?? 'easy,normal,strong').split(',');
    const rounds = Number(process.argv[4] ?? 20);
    if (profiles.length < 2 || profiles.length > 5) throw new Error('強さは2〜5個指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runTables({ tables, profiles, rounds });
    console.log(`${tables}卓×${rounds}ラウンド（${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    profiles.forEach((p, i) => {
        const n = Math.max(1, r.finished);
        console.log(`${i + 1}番目（${p}）勝率 ${(r.wins[i] / n * 100).toFixed(1)}%・最後の持ち点の平均 ${(r.chips[i] / n).toFixed(0)}・持ち点を使い切った割合 ${(r.broke[i] / n * 100).toFixed(1)}%`);
    });
}
