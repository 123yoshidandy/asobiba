/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数] [盤の大きさ 7|9|11] [unarmed（丸腰の王）]
 *   例: node scripts/cpu-match.mjs 20 strong normal 2 11
 * 非対称なゲームなので、試合ごとに A と B の陣営（攻め手・守り手）を入れ替える（偶数番は A が攻め手）。
 * CPU は乱数をほとんど使わず、同じ局面なら（ほぼ）同じ手を打つので、最初の数手（既定2手ずつ）をシード付きの乱数で打ってから CPU に任せる
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

// aAttacks：A が攻め手か
export function playMatch({ a, b, aAttacks, seed, opening = 2, size = 11, unarmed = false }) {
    // 席0 を攻め手にして、A が攻め手なら A を席0 に置く
    const levels = aAttacks ? [a, b] : [b, a];
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { size, firstSeat: 0, unarmed });
    const random = createRandom(seed);
    const times = { a: [], b: [] };
    while (!game.isOver() && game.ply < opening) {
        const moves = game.moves();
        const m = moves[Math.floor(random() * moves.length)];
        game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
    }
    let steps = 0;
    while (!game.isOver() && steps < 400) {
        const seat = game.current;
        const isA = (seat === 0) === aAttacks;
        const started = performance.now();
        if (!runCpuStep(game)) break; // 進まなかった
        times[isA ? 'a' : 'b'].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 2, size = 11, unarmed = false }) {
    const r = { finished: 0, stuck: 0, draws: 0, winsA: 0, winsB: 0, asAttacker: { games: 0, winsA: 0, draws: 0 }, asDefender: { games: 0, winsA: 0, draws: 0 }, roleWins: { attackers: 0, defenders: 0 }, timesA: [], timesB: [], plies: [] };
    for (let i = 0; i < games; i++) {
        const aAttacks = i % 2 === 0;
        const { game, times } = playMatch({ a, b, aAttacks, seed: seedBase + Math.floor(i / 2), opening, size, unarmed });
        r.timesA.push(...times.a);
        r.timesB.push(...times.b);
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
        r.plies.push(game.ply);
        const bucket = aAttacks ? r.asAttacker : r.asDefender;
        bucket.games++;
        if (game.winner === null) {
            r.draws++;
            bucket.draws++;
            continue;
        }
        r.roleWins[game.winner === game.attackerSeat ? 'attackers' : 'defenders']++;
        const aSeat = aAttacks ? 0 : 1;
        if (game.winner === aSeat) {
            r.winsA++;
            bucket.winsA++;
        } else r.winsB++;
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
    const opening = Number(process.argv[5] ?? 2);
    const size = Number(process.argv[6] ?? 11);
    const unarmed = process.argv[7] === 'unarmed';
    const r = runMatches({ games, a, b, opening, size, unarmed });
    const pct = (v, of = r.finished) => `${(v / Math.max(1, of) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}、陣営は交代、最初の${opening}手はランダム、${size}×${size}${unarmed ? '、丸腰の王' : ''}）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・引き分け ${r.draws}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}`);
    console.log(`${a} が攻め手のとき：勝ち ${r.asAttacker.winsA}/${r.asAttacker.games}（引き分け ${r.asAttacker.draws}）`);
    console.log(`${a} が守り手のとき：勝ち ${r.asDefender.winsA}/${r.asDefender.games}（引き分け ${r.asDefender.draws}）`);
    console.log(`陣営ごと：攻め手 ${r.roleWins.attackers}勝・守り手 ${r.roleWins.defenders}勝`);
    console.log(`平均の手数 ${(r.plies.reduce((s, v) => s + v, 0) / Math.max(1, r.plies.length)).toFixed(0)}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
