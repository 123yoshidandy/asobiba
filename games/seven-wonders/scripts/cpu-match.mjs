#!/usr/bin/env node
/**
 * CPU 同士の試合をたくさん回して、強さ（勝率・平均点）と速さ、止まらずに終わるかを測る
 *
 * 使い方：node scripts/cpu-match.mjs [試合数] [強さの並び（カンマ区切り）] [面 A|B|random]
 *   例：node scripts/cpu-match.mjs 100 normal,strong,normal
 * 席の順番による有利・不利を消すため、試合ごとに強さの並びをずらす
 */

import Game from '../public/js/game.js';
import { runCpuRound } from '../public/js/cpu-player.js';

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
function winnersOf(seats, seed) {
    const game = new Game(seats.map((l, i) => ({ name: `${l}${i}`, isCPU: true })), { seed, sides: 'A' });
    for (let steps = 0; !game.isOver() && steps < 200; steps++) {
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
        const winners = winnersOf(levels.map((_, seat) => levels[(seat + shift) % n]), 9000 + Math.floor(k / n));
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
    const games = Number(process.argv[2] ?? 50);
    const levels = (process.argv[3] ?? 'normal,strong,normal').split(',');
    const sides = process.argv[4] ?? 'A';
    const n = levels.length;

    const keys = ['military', 'treasury', 'wonder', 'civilian', 'science', 'commercial', 'guilds', 'total'];
    const stats = Object.fromEntries([...new Set(levels)].map(l => [l, { seats: 0, wins: 0, ...Object.fromEntries(keys.map(k => [k, 0])) }]));
    let stalls = 0;
    let totalMs = 0;
    let rounds = 0;

    for (let g = 0; g < games; g++) {
        const shift = g % n;
        const seatLevels = levels.map((_, i) => levels[(i + shift) % n]);
        const game = new Game(seatLevels.map((l, i) => ({ name: `${l}${i}`, isCPU: true })), { seed: 9000 + g, sides });
        let steps = 0;
        while (!game.isOver() && steps < 200) {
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

    console.log(`${games} 試合（${levels.join(' 対 ')}、${sides} 面）、止まった試合 ${stalls}`);
    Object.entries(stats).forEach(([level, s]) => {
        const per = k => (s[k] / s.seats).toFixed(1);
        const seatsPerGame = s.seats / games;
        console.log(`${level.padEnd(7)} 勝率 ${(100 * s.wins / games / seatsPerGame).toFixed(1)}%（席あたり）  平均 ${per('total')} 点（軍事 ${per('military')}・お金 ${per('treasury')}・不思議 ${per('wonder')}・市民 ${per('civilian')}・科学 ${per('science')}・商業 ${per('commercial')}・ギルド ${per('guilds')}）`);
    });
    console.log(`全員が 1 回選ぶのにかかる計算：平均 ${(totalMs / rounds).toFixed(1)}ms`);
}
