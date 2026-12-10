/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数] [がちょうの数 13|15|17] [diag|ortho]
 *   例: node scripts/cpu-match.mjs 20 strong normal 2 15 ortho
 * 非対称なゲームなので、試合ごとに A と B の陣営（きつね・がちょう）を入れ替える（偶数番は A がきつね）。
 * CPU は乱数をほとんど使わないので、最初の数手（既定2手ずつ）をシード付きの乱数で打ってから CPU に任せる
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

// aFox：A がきつねか
export function playMatch({ a, b, aFox, seed, opening = 2, geese = 15, variant = 'ortho' }) {
    const levels = aFox ? [a, b] : [b, a];
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { geese, variant, firstSeat: 0 });
    const random = createRandom(seed);
    const times = { a: [], b: [] };
    while (!game.isOver() && game.ply < opening) {
        const moves = game.moves();
        const m = moves[Math.floor(random() * moves.length)];
        game.applyCommand(game.current, { type: 'move', path: m.path });
    }
    let steps = 0;
    while (!game.isOver() && steps < 900) {
        const isA = (game.current === 0) === aFox;
        const started = performance.now();
        if (!runCpuStep(game)) break;
        times[isA ? 'a' : 'b'].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 2, geese = 15, variant = 'ortho' }) {
    const r = { finished: 0, stuck: 0, draws: 0, winsA: 0, winsB: 0, asFox: { games: 0, winsA: 0, draws: 0 }, asGeese: { games: 0, winsA: 0, draws: 0 }, roleWins: { fox: 0, geese: 0 }, timesA: [], timesB: [], plies: [] };
    for (let i = 0; i < games; i++) {
        const aFox = i % 2 === 0;
        const { game, times } = playMatch({ a, b, aFox, seed: seedBase + Math.floor(i / 2), opening, geese, variant });
        r.timesA.push(...times.a);
        r.timesB.push(...times.b);
        if (!game.isOver()) { r.stuck++; continue; }
        r.finished++;
        r.plies.push(game.ply);
        const bucket = aFox ? r.asFox : r.asGeese;
        bucket.games++;
        if (game.winner === null) { r.draws++; bucket.draws++; continue; }
        r.roleWins[game.winner === game.foxSeat ? 'fox' : 'geese']++;
        const aSeat = aFox ? 0 : 1;
        if (game.winner === aSeat) { r.winsA++; bucket.winsA++; } else r.winsB++;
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
    const geese = Number(process.argv[6] ?? 15);
    const variant = process.argv[7] ?? 'ortho';
    const r = runMatches({ games, a, b, opening, geese, variant });
    const pct = (v, of = r.finished) => `${(v / Math.max(1, of) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}、陣営は交代、最初の${opening}手はランダム、がちょう${geese}羽・${variant}）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・引き分け ${r.draws}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}`);
    console.log(`${a} がきつねのとき：勝ち ${r.asFox.winsA}/${r.asFox.games}（引き分け ${r.asFox.draws}）`);
    console.log(`${a} ががちょうのとき：勝ち ${r.asGeese.winsA}/${r.asGeese.games}（引き分け ${r.asGeese.draws}）`);
    console.log(`陣営ごと：きつね ${r.roleWins.fox}勝・がちょう ${r.roleWins.geese}勝`);
    console.log(`平均の手数 ${(r.plies.reduce((s, v) => s + v, 0) / Math.max(1, r.plies.length)).toFixed(0)}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
