// 面ごとに、自動の打ち手が消し切れる配りの番号を探して、levels.js の VARIANTS を書き直す
// 使い方: node scripts/pick-levels.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { applyCommand, createGame } from '../public/js/game.js';
import { buildLevel, LEVEL_COUNT, levelParams, VARIANTS } from '../public/js/levels.js';
import { solve } from './solver.mjs';

const found = [];
for (let level = 1; level <= LEVEL_COUNT; level++) {
    let variant = 0;
    let result;
    for (; variant < 40; variant++) {
        VARIANTS[level - 1] = variant;
        if (!buildLevel(level).rows.length) continue;
        result = solve(createGame({ level }));
        if (result.won) break;
    }
    if (!result?.won) throw new Error(`面 ${level} を消し切れる配りがありません`);
    found.push(variant);
    console.log(level, levelParams(level).colors, variant, result.shots);
}
const file = new URL('../public/js/levels.js', import.meta.url);
writeFileSync(file, readFileSync(file, 'utf8').replace(/export const VARIANTS = \[[^\]]*\];/, `export const VARIANTS = [${found.join(', ')}];`));
