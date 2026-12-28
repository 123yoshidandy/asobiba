#!/usr/bin/env node
/**
 * CPU 同士の試合をたくさん回して、強さ（勝率・平均点）と速さ、止まらずに終わるかを測る
 *
 * 使い方：node scripts/cpu-match.mjs [試合数] [強さの並び（easy・normal・strong・random のカンマ区切り）]
 *   例：node scripts/cpu-match.mjs 400 normal,easy,normal,easy
 * 席の順番による有利・不利を消すため、試合ごとに強さの並びをずらす
 */

import Game from '../public/js/game.js';
import { runCpuRound } from '../public/js/cpu-player.js';

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
function winnersOf(seats, seed) {
    const game = new Game(seats.map((l, i) => ({ name: `${l}${i}`, isCPU: true })), { seed });
    for (let steps = 0; !game.isOver() && steps < 40; steps++) {
        if (!runCpuRound(game, s => seats[s])) break;
    }
    return game.isOver() ? game.winners() : null;
}

// 強さを測る道具（scripts/cpu-strength.mjs）から呼ぶ形。同じ配りを人数分、強さの並びを1席ずつずらして打つ
// wins は levels の位置ごと。seedBase は開始番号（1なら最初の配りから）
export function runMatches({ games, levels, seedBase = 1 }) {
    const n = levels.length;
    const wins = Array(n).fill(0);
    let finished = 0;
    let stuck = 0;
    let draws = 0;
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const shift = k % n;
        const winners = winnersOf(levels.map((_, seat) => levels[(seat + shift) % n]), 7000 + Math.floor(k / n));
        if (!winners) {
            stuck++;
            continue;
        }
        finished++;
        if (!winners.length) draws++;
        for (const seat of winners) wins[(seat + shift) % n] += 1 / winners.length;
    }
    return { wins, draws, finished, stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const levels = (process.argv[3] ?? 'normal,easy').split(',');
    const n = levels.length;

    const keys = ['forest', 'meadow', 'love', 'trio', 'king', 'island', 'river', 'trex', 'total'];
    const stats = Object.fromEntries([...new Set(levels)].map(l => [l, { seats: 0, wins: 0, ...Object.fromEntries(keys.map(k => [k, 0])) }]));
    let stalls = 0;
    let totalMs = 0;
    let rounds = 0;

    for (let g = 0; g < games; g++) {
        const shift = g % n;
        const seatLevels = levels.map((_, i) => levels[(i + shift) % n]);
        const game = new Game(seatLevels.map((l, i) => ({ name: `${l}${i}`, isCPU: true })), { seed: 7000 + g });
        let steps = 0;
        while (!game.isOver() && steps < 40) {
            const start = performance.now();
            const moved = runCpuRound(game, seat => seatLevels[seat]);
            totalMs += performance.now() - start;
            rounds++;
            steps++;
            if (!moved) break;
        }
        if (!game.isOver()) {
            stalls++;
            continue;
        }
        const winners = game.winners();
        game.scores.forEach((s, seat) => {
            const st = stats[seatLevels[seat]];
            st.seats++;
            keys.forEach(k => { st[k] += s[k]; });
            if (winners.includes(seat)) st.wins += 1 / winners.length;
        });
    }

    console.log(`${games} 試合（${levels.join(' 対 ')}）、止まった試合 ${stalls}`);
    Object.entries(stats).forEach(([level, s]) => {
        const per = k => (s[k] / s.seats).toFixed(1);
        const seatsPerGame = s.seats / games;
        console.log(`${level.padEnd(7)} 勝率 ${(100 * s.wins / games / seatsPerGame).toFixed(1)}%（席あたり。互角なら ${(100 / n).toFixed(1)}%）  平均 ${per('total')} 点（森 ${per('forest')}・草原 ${per('meadow')}・恋人 ${per('love')}・木 ${per('trio')}・王 ${per('king')}・島 ${per('island')}・川 ${per('river')}・ティラノ ${per('trex')}）`);
    });
    console.log(`全員が 1 回選ぶのにかかる計算：平均 ${(totalMs / rounds).toFixed(2)}ms`);
}
