#!/usr/bin/env node
/**
 * ソルバーの測定：シードを順に解かせて、上がれた・上がれない・決まらない の割合と、かかった時間を出す
 * 上がれた手順は、ルール（game.js）に通して本当に上がることを確かめる
 *
 * 使い方：node scripts/solver-bench.mjs [配置の数=200] [調べる局面の上限=既定]
 */

import { createGame, applyCommand, mixSeed } from '../public/js/game.js';
import { solve, DEFAULT_MAX_NODES } from '../public/js/solver.js';

const count = Number(process.argv[2] ?? 200);
const maxNodes = Number(process.argv[3] ?? DEFAULT_MAX_NODES);
let failed = false;

for (const redeals of [1, 2, 3, 0]) {
    const tally = { solved: 0, unsolvable: 0, unknown: 0 };
    let total = 0;
    let worst = 0;
    let steps = 0;
    for (let i = 0; i < count; i++) {
        const game = createGame({ seed: mixSeed(20261210, i), redeals });
        const started = performance.now();
        const result = solve(game, { maxNodes });
        const ms = performance.now() - started;
        total += ms;
        worst = Math.max(worst, ms);
        tally[result.status]++;
        if (result.status !== 'solved') continue;
        steps += result.commands.length;
        for (const command of result.commands) {
            if (!applyCommand(game, command).ok) {
                failed = true;
                break;
            }
        }
        if (!game.won) {
            failed = true;
            console.error(`手順が上がりまで届かない：めくり直し ${redeals}・配置 ${i}`);
        }
    }
    const rate = (n) => `${(n / count * 100).toFixed(1)}%`;
    const label = redeals === 0 ? '無制限' : `${redeals}回`;
    console.log(`めくり直し ${label}（${count}配置・上限 ${maxNodes} 局面）：上がれた ${rate(tally.solved)}・上がれない ${rate(tally.unsolvable)}・決まらない ${rate(tally.unknown)}`
        + `　平均 ${(total / count).toFixed(0)}ms・最長 ${worst.toFixed(0)}ms・手順の平均 ${tally.solved ? Math.round(steps / tally.solved) : 0} 手`);
}
process.exit(failed ? 1 : 0);
