/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数] [遊び方]
 *   例: node scripts/cpu-match.mjs 200 strong normal
 *   例: node scripts/cpu-match.mjs 20 normal easy 4 misere（遊び方は hex、gravity、three、size=6 のようにカンマで並べる）
 * リバーシには乱数がなく、CPU は同じ局面なら同じ手を打つ。そのままでは毎回同じ試合になるので、
 * 最初の数手（既定4手）をシード付きの乱数で打ってから CPU に任せる。試合ごとに席（黒・白）を入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

// 遊び方の指定（カンマ区切り。値のない名前は true）を、ゲームの設定にする
export const parseOptions = (text = '') => Object.fromEntries(text.split(',').filter(Boolean).map((part) => {
    const [key, value] = part.split('=');
    return [key, value === undefined ? true : /^\d+$/.test(value) ? Number(value) : value];
}));

// A と B を席に割り当てる。2人は試合ごとに入れ替え、協力は「ふたり」と相手の CPU、3人は A が1人で席を順に回る。
// team は A の側（協力）か席。勝った側・席がこれなら A の勝ち
function seating(a, b, i, options) {
    if (options.three) return { levels: [0, 1, 2].map(s => (s === i % 3 ? a : b)), team: i % 3, round: Math.floor(i / 3) };
    const swap = i % 2 === 1;
    const [x, y] = swap ? [b, a] : [a, b];
    return { levels: options.coop ? [x, x, y] : [x, y], team: swap ? 1 : 0, round: Math.floor(i / 2) };
}

export function playMatch({ levels, seed, opening = 4, options = {} }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { ...options, seed });
    const random = createRandom(seed);
    const times = levels.map(() => []);
    while (!game.isOver() && game.ply < opening) {
        const moves = game.moves();
        if (!game.applyCommand(game.turnSeat(), { type: 'move', sq: moves[Math.floor(random() * moves.length)] })) break;
    }
    let steps = 0;
    while (!game.isOver() && steps < 300) {
        const seat = game.turnSeat();
        const started = performance.now();
        if (!runCpuStep(game)) break; // 進まなかった
        times[seat].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 4, options = {} }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0, seatWins: [0, 0, 0], discsA: 0, timesA: [], timesB: [] };
    for (let i = 0; i < games; i++) {
        const { levels, team, round } = seating(a, b, i, options);
        const { game, times } = playMatch({ levels, seed: seedBase + round, opening, options });
        times.forEach((list, seat) => (levels[seat] === a ? r.timesA : r.timesB).push(...list));
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
        const { black, white } = game.counts();
        if (!options.three) r.discsA += team === 1 ? white - black : black - white;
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
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}・引き分け ${pct(r.draws)}・${a} から見た石の差 平均 ${(r.discsA / Math.max(1, r.finished)).toFixed(1)}`);
    console.log(`席ごと：黒 ${pct(r.seatWins[0])}・白 ${pct(r.seatWins[1])}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
