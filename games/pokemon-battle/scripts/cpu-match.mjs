/**
 * CPU 同士を多数回対戦させて、強さごとの勝率・決着のしかた・進まなくなった試合を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [最初のシード] [決まりの版（省くと2）]
 *   強さの組（やさしい・ふつう・つよい）ごとに、先手と後手を入れ替えて半分ずつ遊ぶ
 */

import Game from '../public/js/game.js';
import { chooseCommand, bestAction, searchAction, LEVELS, LEVEL_NAMES } from '../public/js/cpu-player.js';

const MAX_STEPS = 2000;

// levels[seat] の強さで、終局まで打つ
export function playMatch({ levels, seed, first = 0, rules = 1 }) {
    const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, first, rules });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = game.actors()[0];
        const command = chooseCommand(game, seat, levels[seat]);
        if (!command || !game.applyCommand(seat, command)) break;
        steps++;
    }
    return game;
}

// a と b の強さで games 試合。a の勝ち・負け・引き分けと、KO・判定の数、進まなくなった数
export function runMatches({ a, b, games, seedBase = 1, rules = 1 }) {
    const r = { wins: 0, losses: 0, draws: 0, ko: 0, time: 0, stuck: 0, rounds: 0 };
    for (let n = 0; n < games; n++) {
        const aSeat = n % 2;
        const levels = aSeat === 0 ? [a, b] : [b, a];
        const game = playMatch({ levels, seed: seedBase + Math.floor(n / 2), first: 0, rules });
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        const w = game.result.winner;
        if (w === null) r.draws++;
        else if (w === aSeat) r.wins++;
        else r.losses++;
        r[game.result.reason]++;
        r.rounds += game.round;
    }
    return r;
}

// 版3の「つよい」（相手の返しまで読む）と、1手だけを見る考え方の対戦。先手後手と席を4局で一巡させる
export function compareSearch({ games, seedBase = 1, candidates }) {
    let wins = 0;
    const times = [];
    for (let k = 0; k < games; k++) {
        const me = k % 2;
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: seedBase + (k >> 2), rules: 3, first: (k >> 1) % 2 });
        while (!game.isOver()) {
            const seat = game.actors()[0];
            let command;
            if (game.phase === 'setup') command = chooseCommand(game, seat, 'strong');
            else if (seat === me) {
                const t = performance.now();
                command = searchAction(game, seat, candidates) ?? { type: 'end' };
                times.push(performance.now() - t);
            } else command = bestAction(game, seat) ?? { type: 'end' };
            if (!game.applyCommand(seat, command)) throw new Error(game.lastError);
        }
        wins += game.result.winner === me ? 1 : game.result.winner === null ? 0.5 : 0;
    }
    times.sort((a, b) => a - b);
    const at = (rate) => times[Math.min(times.length - 1, Math.floor(times.length * rate))];
    return { rate: wins / games, games, median: at(0.5), p90: at(0.9), max: at(1) };
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'search') {
    const r = compareSearch({ games: Number(process.argv[3] ?? 400), seedBase: Number(process.argv[4] ?? 1), candidates: process.argv[5] ? Number(process.argv[5]) : undefined });
    console.log(`先を読む つよい 対 1手だけ：勝率 ${(r.rate * 100).toFixed(1)}%（${r.games} 戦）`);
    console.log(`1手の時間 ms：中央 ${r.median.toFixed(1)}・90% ${r.p90.toFixed(1)}・最大 ${r.max.toFixed(1)}`);
} else if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 40);
    const seedBase = Number(process.argv[3] ?? 1);
    const rules = Number(process.argv[4] ?? 3);
    const pairs = [['normal', 'easy'], ['strong', 'easy'], ['strong', 'normal'], ['strong', 'strong']];
    let stuck = 0;
    for (const [a, b] of pairs) {
        const started = Date.now();
        const r = runMatches({ a, b, games, seedBase, rules });
        stuck += r.stuck;
        const done = games - r.stuck;
        console.log(`${LEVEL_NAMES[a]} 対 ${LEVEL_NAMES[b]}・${games}試合（${((Date.now() - started) / 1000).toFixed(1)}秒）`
            + `：${r.wins}勝 ${r.losses}敗 ${r.draws}分（勝率 ${(100 * r.wins / Math.max(1, done)).toFixed(0)}%）`
            + ` KO ${r.ko}・判定 ${r.time}・平均 ${(r.rounds / Math.max(1, done)).toFixed(1)}ターン${r.stuck ? `・進まなくなった ${r.stuck}` : ''}`);
    }
    if (stuck) process.exitCode = 1;
    console.log(`強さ：${LEVELS.map(l => LEVEL_NAMES[l]).join(' < ')}`);
}
