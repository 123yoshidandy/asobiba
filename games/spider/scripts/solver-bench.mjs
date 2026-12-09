#!/usr/bin/env node
/**
 * ソルバーの測定：シードを順に解かせて、上がれた・決まらない の割合と、かかった時間を出す
 * 上がれた手順は、ルール（game.js）に通して本当に上がることを確かめる
 *
 * 使い方：node scripts/solver-bench.mjs [配置の数=60] [調べる局面の上限=60000]
 */

import { createGame, applyCommand, mixSeed, SUIT_COUNTS } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';

const count = Number(process.argv[2] ?? 60);
const maxNodes = Number(process.argv[3] ?? 60000);
let failed = false;

for (const suits of SUIT_COUNTS) {
    let solved = 0;
    let total = 0;
    let worst = 0;
    let steps = 0;
    for (let i = 0; i < count; i++) {
        const game = createGame({ seed: mixSeed(20261210, i), suits });
        const started = performance.now();
        const result = solve(game, { maxNodes });
        const ms = performance.now() - started;
        total += ms;
        worst = Math.max(worst, ms);
        if (result.status !== 'solved') continue;
        solved++;
        steps += result.commands.length;
        for (const command of result.commands) {
            if (!applyCommand(game, command).ok) {
                failed = true;
                break;
            }
        }
        if (!game.won) {
            failed = true;
            console.error(`手順が上がりまで届かない：${suits}種類・配置 ${i}`);
        }
    }
    const rate = `${(solved / count * 100).toFixed(1)}%`;
    console.log(`${suits}種類（${count}配置・上限 ${maxNodes} 局面）：上がれた ${rate}・決まらない ${(100 - solved / count * 100).toFixed(1)}%`
        + `　平均 ${(total / count).toFixed(0)}ms・最長 ${worst.toFixed(0)}ms・手順の平均 ${solved ? Math.round(steps / solved) : 0} 手`);
}
process.exit(failed ? 1 : 0);
