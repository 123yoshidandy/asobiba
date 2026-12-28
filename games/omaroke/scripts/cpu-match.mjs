#!/usr/bin/env node
/**
 * CPU 同士の試合をたくさん回して、止まらずに終わるか、役割ごとの勝率、手番の数を測る
 *
 * 使い方：node scripts/cpu-match.mjs [試合数] [人数] [強さ（easy・normal・strong・mixed・normal+strong など）] [ルール（basic・expert）]
 *   mixed と A+B は席ごとに強さを交互にし、役割 × 強さごとの勝率も出す
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const STEP_LIMIT = 5000;

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
function winnersOf(seats, seed) {
    const game = new Game(seats.map((level, i) => ({ name: `P${i}`, isCPU: true })), { seed, mode: 'basic' });
    for (let k = 0; !game.isOver() && k < STEP_LIMIT; k++) {
        const seat = game.actors().find(s => game.players[s].isCPU);
        if (!runCpuStep(game, seats[seat])) break;
    }
    return game.isOver() ? game.winners : null;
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
    const games = Number(process.argv[2] ?? 200);
    const n = Number(process.argv[3] ?? 5);
    const level = process.argv[4] ?? 'normal';
    const mode = process.argv[5] ?? 'basic';
    // 'normal+easy' のように、2つの強さを席ごとに交互にする（mixed は normal+easy）
    const pair = level === 'mixed' ? ['normal', 'easy'] : level.includes('+') ? level.split('+') : null;

    const sides = { gym: 0, challenger: 0, rocket: 0 };
    // 役割 × 強さごとの勝率（勝ち負けは役割で大きく変わるので、同じ役割どうしで比べる）
    const byRole = {};
    let stalls = 0;
    let turns = 0;
    let steps = 0;

    for (let g = 0; g < games; g++) {
        const levels = Array.from({ length: n }, (_, i) => (pair ? ((i + g) % 2 ? pair[1] : pair[0]) : level));
        const game = new Game(levels.map((l, i) => ({ name: `${l}${i}`, isCPU: true })), { seed: 9000 + g, mode });
        let k = 0;
        while (!game.isOver() && k < STEP_LIMIT) {
            const seat = game.actors().find(s => game.players[s].isCPU);
            if (!runCpuStep(game, levels[seat])) break;
            k++;
        }
        steps += k;
        if (!game.isOver()) {
            stalls++;
            continue;
        }
        sides[game.winnerSide]++;
        turns += game.turn.number;
        game.players.forEach(p => {
            const key = `${p.role}/${levels[p.id]}`;
            byRole[key] ??= { seats: 0, wins: 0 };
            byRole[key].seats++;
            if (game.winners.includes(p.id)) byRole[key].wins++;
        });
    }

    const done = games - stalls;
    console.log(`${games} 試合（${n} 人・${level}・${mode}）、止まった試合 ${stalls}`);
    console.log(`勝った側：ジム ${(100 * sides.gym / done).toFixed(1)}%・挑戦者 ${(100 * sides.challenger / done).toFixed(1)}%・ロケット団 ${(100 * sides.rocket / done).toFixed(1)}%`);
    console.log(`平均の手番 ${(turns / done).toFixed(1)}、平均の操作 ${(steps / games).toFixed(0)}`);
    if (pair) {
        Object.entries(byRole).sort().forEach(([k, s]) => console.log(`${k.padEnd(18)} 勝率 ${(100 * s.wins / s.seats).toFixed(1)}%（${s.seats} 席）`));
        // 強さごとの全体の勝率（同じ役割の席数が強さで違うので、役割ごとの勝率を同じ重みで平均する）
        for (const lv of pair) {
            const rows = Object.entries(byRole).filter(([k]) => k.endsWith(`/${lv}`)).map(([, s]) => s.wins / s.seats);
            console.log(`${lv.padEnd(8)} 役割ごとの勝率の平均 ${(100 * rows.reduce((a, b) => a + b, 0) / rows.length).toFixed(1)}%`);
        }
    }
}
