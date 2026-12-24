// もちころの問題の組（public/js/puzzles/mochikoro/pool.js）を作り直す
// 使い方: node scripts/build-pool.mjs [難しさごとの数（既定 200）]（games/mochikoro で）
//
// SPECS で pool の付いた難しさ（むずかしい）ごとに、logic.js の buildPuzzle（必要な理屈の強さが範囲に入る問題を作る）で作り、
// 仮置きの多いもの・読みの長いもの（isReadable）を除き、1問ずつ、解が1つなことをもう一度確かめてから並べる。同じ問題（回したもの・裏返したものも）は入れない。
// 乱数のシードは決めてあるので、何度流しても同じ組になる
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPECS, buildPuzzle, isReadable, countSolutions, neededLevel, encode, transform } from '../public/js/puzzles/mochikoro/logic.js';
import { createRandom, hashSeed } from '../public/js/random.js';

const COUNT = Number(process.argv[2] ?? 200);
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/js/puzzles/mochikoro/pool.js');

const pool = {};
for (const [difficulty, spec] of Object.entries(SPECS)) {
    if (!spec.pool) continue;
    const random = createRandom(hashSeed(`mochikoro-pool-${difficulty}`));
    const seen = new Set();
    const list = [];
    const started = Date.now();
    const levels = {};
    while (list.length < COUNT) {
        const puzzle = buildPuzzle(spec, random);
        if (!isReadable(puzzle)) continue;
        const variants = Array.from({ length: 8 }, (_, k) => encode(transform(puzzle, k)));
        if (variants.some(text => seen.has(text))) continue;
        if (countSolutions(puzzle, 2).count !== 1) throw new Error(`解が1つでない問題ができた: ${encode(puzzle)}`);
        seen.add(variants[0]);
        list.push(variants[0]);
        const level = neededLevel(puzzle);
        levels[level] = (levels[level] ?? 0) + 1;
        if (list.length % 20 === 0) console.log(`  ${difficulty}: ${list.length} 問（${((Date.now() - started) / 1000).toFixed(0)} 秒）`);
    }
    console.log(`${difficulty}: ${list.length} 問（${((Date.now() - started) / 1000).toFixed(1)} 秒）必要な理屈の強さ ${JSON.stringify(levels)}`);
    pool[difficulty] = list;
}

const body = Object.entries(pool).map(([difficulty, list]) => `    ${difficulty}: [\n${list.map(text => `        '${text}'`).join(',\n')}\n    ]`).join(',\n');
fs.writeFileSync(OUT, `/**
 * もちころの問題の組（scripts/build-pool.mjs が作る。手で直さない）
 * むずかしいを ${COUNT} 問。どれも解が1つで、理屈だけで解け、モチの角のつながりを使う理屈（link）が要ることを確かめてある
 * 1問は行ごとに / で区切る。数字のないマスは .、数字は 1〜9 は数字、10 以上は a から（logic.js の decode）
 */

export const POOL = {
${body}
};
`);
console.log(`書きました: ${OUT}`);
