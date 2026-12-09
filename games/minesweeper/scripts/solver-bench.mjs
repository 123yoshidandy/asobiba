#!/usr/bin/env node
/**
 * ソルバーの測定：運に頼らず解ける盤の割合と、盤を選ぶまでの候補の数・時間
 *   node scripts/solver-bench.mjs [盤の数（既定 300）]
 */

import { LEVELS, LEVEL_IDS, makeMines } from '../public/js/game.js';
import { solvesFrom, pickLayout } from '../public/js/solver.js';

const count = Number(process.argv[2]) || 300;

for (const level of LEVEL_IDS) {
    const { cols, rows } = LEVELS[level];
    let solved = 0;
    let started = performance.now();
    for (let k = 0; k < count; k++) {
        const start = (k * 37 + 11) % (cols * rows);
        if (solvesFrom(level, makeMines(level, k + 1, start), start).solved) solved++;
    }
    const perBoard = (performance.now() - started) / count;
    let attempts = 0;
    let longest = 0;
    let failed = 0;
    started = performance.now();
    for (let k = 0; k < count; k++) {
        const picked = pickLayout(k + 1000, level, (k * 37 + 11) % (cols * rows), { limit: 400 });
        attempts += picked.index + 1;
        longest = Math.max(longest, picked.index + 1);
        if (!picked.solved) failed++;
    }
    const perPick = (performance.now() - started) / count;
    console.log(`${LEVELS[level].label}：解ける盤 ${(solved / count * 100).toFixed(1)}%（1盤 ${perBoard.toFixed(2)}ms）／ 選ぶまでの候補 平均 ${(attempts / count).toFixed(1)}・最長 ${longest}・見つからず ${failed}／ 1回 ${perPick.toFixed(1)}ms`);
}
