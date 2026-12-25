/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数] [遊び方]
 *   例: node scripts/cpu-match.mjs 100 strong normal
 *   例: node scripts/cpu-match.mjs 20 normal easy 4 sides（遊び方は misere、pop、coop、size=5x4 のようにカンマで並べる）
 * 四目並べには乱数がなく、CPU は同じ局面なら同じ手を打つ。そのままでは毎回同じ試合になるので、
 * 最初の数手（既定4手）をシード付きの乱数で打ってから CPU に任せる。試合ごとに席（赤・黄）を入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

// 遊び方の指定（カンマ区切り。値のない名前は true）を、ゲームの設定にする
export const parseOptions = (text = '') => Object.fromEntries(text.split(',').filter(Boolean).map((part) => {
    const [key, value] = part.split('=');
    return [key, value === undefined ? true : /^\d+$/.test(value) ? Number(value) : value];
}));

// A と B を席に割り当てる。試合ごとに入れ替え、協力は「ふたり」と相手の CPU。team は A の側
function seating(a, b, i, options) {
    const swap = i % 2 === 1;
    const [x, y] = swap ? [b, a] : [a, b];
    return { levels: options.coop ? [x, x, y] : [x, y], team: swap ? 1 : 0, round: Math.floor(i / 2) };
}

export function playMatch({ levels, seed, opening = 4, options = {} }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), options);
    const random = createRandom(seed);
    const times = levels.map(() => []);
    while (!game.isOver() && game.ply < opening) {
        const moves = game.sides
            ? game.pushes().map(({ side, line }) => ({ type: 'push', side, line }))
            : game.moves().map(col => ({ type: 'drop', col }));
        if (!game.applyCommand(game.turnSeat(), moves[Math.floor(random() * moves.length)])) break;
    }
    let steps = 0;
    while (!game.isOver() && steps < 1000) {
        const seat = game.turnSeat();
        const started = performance.now();
        if (!runCpuStep(game)) break; // 進まなかった
        times[seat].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 4, options = {} }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0, seatWins: [0, 0], timesA: [], timesB: [] };
    for (let i = 0; i < games; i++) {
        const { levels, team, round } = seating(a, b, i, options);
        const { game, times } = playMatch({ levels, seed: seedBase + round, opening, options });
        times.forEach((list, seat) => (levels[seat] === a ? r.timesA : r.timesB).push(...list));
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
        if (game.winner !== null) r.seatWins[game.winner]++;
        if (game.winner === null) r.draws++;
        else if (game.winner === team) r.winsA++;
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
    const games = Number(process.argv[2] ?? 100);
    const a = process.argv[3] ?? 'normal';
    const b = process.argv[4] ?? 'easy';
    const opening = Number(process.argv[5] ?? 4);
    const options = parseOptions(process.argv[6]);
    const r = runMatches({ games, a, b, opening, options });
    const pct = (v) => `${(v / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}、最初の${opening}手はランダム${process.argv[6] ? `、${process.argv[6]}` : ''}）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}・引き分け ${pct(r.draws)}`);
    console.log(`席ごと：赤（先手）${pct(r.seatWins[0])}・黄 ${pct(r.seatWins[1])}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
