/**
 * CPU 同士を多数回対戦させて、勝率・手数・1手の時間・進まなくなった試合を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [人数] [ばらす手数] [long]（最後に long を付けると長跳び。ばらす手数を省くときは - ）
 *   例: node scripts/cpu-match.mjs 20 strong normal 2
 *       node scripts/cpu-match.mjs 6 strong strong 6      （6人。全員つよいで、進まなくなる試合が出ないか）
 * 席は、A と B を交互に割り当てる（席 0 から A・B・A・B…）。試合ごとに割り当てを1つずらして、席の有利・不利をならす。
 * CPU は乱数をほとんど使わず、同じ局面なら（ほぼ）同じ手を打つので、最初の数手（既定 2×人数）をシード付きの乱数で打ってから CPU に任せる
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const STEP_LIMIT = 1500; // 1試合の手数の上限（これを超えたら「進まなくなった」と数える）

export function playMatch({ levels, seed, opening, longJump = false }) {
    const count = levels.length;
    opening ??= 2 * count;
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), longJump ? { longJump: true } : {});
    const random = createRandom(seed);
    const times = levels.map(() => []);
    while (!game.isOver() && game.ply < opening) {
        const moves = game.moves();
        game.applyCommand(game.current, { type: 'move', path: moves[Math.floor(random() * moves.length)].path });
    }
    let steps = 0;
    while (!game.isOver() && steps < STEP_LIMIT) {
        const seat = game.current;
        const started = performance.now();
        if (!runCpuStep(game)) break; // 進まなかった
        times[seat].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, players = 2, seedBase = 1, opening, longJump }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, plies: [], timesA: [], timesB: [], seatsA: 0 };
    for (let i = 0; i < games; i++) {
        const rot = i % 2;
        const isA = Array.from({ length: players }, (_, s) => (s + rot + Math.floor(i / 2)) % 2 === 0);
        const levels = isA.map(x => (x ? a : b));
        r.seatsA = isA.filter(Boolean).length;
        const { game, times } = playMatch({ levels, seed: seedBase + i, opening, longJump });
        isA.forEach((x, s) => (x ? r.timesA : r.timesB).push(...times[s]));
        if (!game.isOver() || game.winner === null) {
            r.stuck++;
            continue;
        }
        r.finished++;
        r.plies.push(game.ply);
        if (isA[game.winner]) r.winsA++;
        else r.winsB++;
    }
    return r;
}

const timeText = (list) => {
    if (!list.length) return '-';
    const sorted = [...list].sort((x, y) => x - y);
    const avg = list.reduce((s, v) => s + v, 0) / list.length;
    return `平均 ${avg.toFixed(1)}ms・99% ${sorted[Math.floor(sorted.length * 0.99)].toFixed(0)}ms・最長 ${sorted.at(-1).toFixed(0)}ms`;
};

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 20);
    const a = process.argv[3] ?? 'normal';
    const b = process.argv[4] ?? 'easy';
    const players = Number(process.argv[5] ?? 2);
    const opening = process.argv[6] === undefined || process.argv[6] === '-' ? undefined : Number(process.argv[6]);
    const longJump = process.argv[7] === 'long';
    const r = runMatches({ games, a, b, players, opening, longJump });
    const pct = (v) => `${(v / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    const avgPly = r.plies.length ? Math.round(r.plies.reduce((s, v) => s + v, 0) / r.plies.length) : 0;
    console.log(`${games}試合（${a} 対 ${b}、${players}人、最初の${opening ?? 2 * players}手はランダム）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}（上限 ${STEP_LIMIT} 手）・平均 ${avgPly} 手（全員で数えた手数）`);
    const share = r.seatsA / players;
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}（${a} は ${r.seatsA}席・全席が同じ強さなら ${(share * 100).toFixed(0)}%）`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
