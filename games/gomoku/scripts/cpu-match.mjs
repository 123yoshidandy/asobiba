/**
 * CPU 同士を多数回対局させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [盤の大きさ] [ばらす手数] [遊び方]
 *   例: node scripts/cpu-match.mjs 20 strong normal 15
 *   例: node scripts/cpu-match.mjs 20 normal easy 15 2 variant=renju（遊び方は field=gravity、swap、trio のようにカンマで並べる）
 *   引数なし（npm run cpu-match）なら、隣り合う強さの組（ふつう 対 やさしい、つよい 対 ふつう）を15路で続けて測る
 * CPU は同じ局面なら同じ手を打つ。そのままでは毎回同じ対局になるので、最初の数手（既定2手）を、真ん中の 5×5 にシード付きの乱数で置いてから CPU に任せる。
 * 五目並べは先手（黒）が有利なので、試合ごとに黒・白を入れ替える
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
    if (options.trio) return { levels: [0, 1, 2].map(s => (s === i % 3 ? a : b)), team: i % 3, round: Math.floor(i / 3) };
    const swap = i % 2 === 1;
    const [x, y] = swap ? [b, a] : [a, b];
    return { levels: options.coop ? [x, x, y] : [x, y], team: swap ? 1 : 0, round: Math.floor(i / 2) };
}

export function playMatch({ levels, seed, size = 15, opening = 2, options = {} }) {
    // 席0が黒
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { size, ...options, seed, black: 0 });
    const random = createRandom(seed);
    const times = levels.map(() => []);
    const mid = Math.floor((size - 1) / 2);
    while (game.moveNumber < opening) {
        const all = game.moves().filter(sq => !game.board[sq]);
        const near = all.filter(sq => Math.abs(Math.floor(sq / size) - mid) <= 2 && Math.abs((sq % size) - mid) <= 2);
        const moves = near.length ? near : all; // 重力の盤は、真ん中に置けない
        if (!game.applyCommand(game.turnSeat(), { type: 'move', sq: moves[Math.floor(random() * moves.length)] })) break;
    }
    let steps = 0;
    const limit = size * size * 2 + 400; // 消える石・特別な手は、盤の目より手数が伸びる
    while (!game.isOver() && steps < limit) {
        const seat = game.turnSeat();
        const started = performance.now();
        if (!runCpuStep(game)) break; // 進まなかった
        times[seat].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, size = 15, seedBase = 1, opening = 2, options = {}, onGame }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0, seatWins: [0, 0, 0], moves: 0, timesA: [], timesB: [] };
    for (let i = 0; i < games; i++) {
        const { levels, team, round } = seating(a, b, i, options);
        const { game, times } = playMatch({ levels, seed: seedBase + round, size, opening, options });
        times.forEach((list, seat) => (levels[seat] === a ? r.timesA : r.timesB).push(...list));
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
        r.moves += game.moveNumber;
        if (game.winner !== null) r.seatWins[game.winner]++;
        if (game.winner === null) r.draws++;
        else if (game.winner === team) r.winsA++;
        else r.winsB++;
        onGame?.(i, game);
    }
    return r;
}

const timeText = (list) => {
    if (!list.length) return '-';
    const sorted = [...list].sort((x, y) => x - y);
    const avg = list.reduce((s, v) => s + v, 0) / list.length;
    return `平均 ${avg.toFixed(0)}ms・99% ${sorted[Math.floor(sorted.length * 0.99)].toFixed(0)}ms・最長 ${sorted.at(-1).toFixed(0)}ms`;
};

function report({ games, a, b, size, opening, options }) {
    const r = runMatches({
        games, a, b, size, opening, options,
        onGame: (i, game) => process.stderr.write(`${i + 1}: ${game.players[0].name}(黒) 対 ${game.players[1].name}(白) ${game.moveNumber}手 → ${game.winner === null ? '引き分け' : game.players[game.winner].name}\n`)
    });
    const pct = (v) => `${(v / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${size}路、${a} 対 ${b}、最初の${opening}手はランダム${process.argv[7] ? `、${process.argv[7]}` : ''}）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・平均 ${(r.moves / Math.max(1, r.finished)).toFixed(0)}手`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}・引き分け ${pct(r.draws)}`);
    console.log(`席ごと：黒 ${pct(r.seatWins[0])}・白 ${pct(r.seatWins[1])}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [count, a, b, size = 15, opening = 2] = process.argv.slice(2);
    const options = parseOptions(process.argv[7]);
    const pairs = a && b ? [[a, b]] : [['normal', 'easy'], ['strong', 'normal']];
    let stuck = 0;
    for (const [x, y] of pairs) {
        stuck += report({ games: Number(count ?? 20), a: x, b: y, size: Number(size), opening: Number(opening), options }).stuck;
        console.log('');
    }
    if (stuck) process.exitCode = 1;
}
