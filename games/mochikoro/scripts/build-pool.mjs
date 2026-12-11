// もちころの問題の組（public/js/puzzles/mochikoro/pool.js）を作り直す
// 使い方: node scripts/build-pool.mjs [難しさごとの数（既定 100）]（games/mochikoro で）
//
// SPECS で pool の付いた難しさ（むずかしい）ごとに、logic.js の buildGraded（必要な理屈の強さが範囲に入る問題を作る）で作り、
// 1問ずつ、解が1つで、理屈だけで解けることをもう一度確かめてから並べる。同じ問題（回したもの・裏返したものも）は入れない。
// 乱数のシードは決めてあるので、何度流しても同じ組になる
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPECS, buildGraded, countSolutions, logicSolve, neededLevel, encode, transform } from '../public/js/puzzles/mochikoro/logic.js';
import { createRandom, hashSeed } from '../public/js/random.js';

const COUNT = Number(process.argv[2] ?? 100);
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
        const puzzle = buildGraded(spec, random);
        const variants = Array.from({ length: 8 }, (_, k) => encode(transform(puzzle, k)));
        if (variants.some(text => seen.has(text))) continue;
        if (countSolutions(puzzle, 2).count !== 1) throw new Error(`解が1つでない問題ができた: ${encode(puzzle)}`);
        if (!logicSolve(puzzle, { level: 3, trial: true }).solved) throw new Error(`理屈で解けない問題ができた: ${encode(puzzle)}`);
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
 * むずかしいを ${COUNT} 問。どれも解が1つで、理屈だけで解け、壁のつながりを使う理屈（link）が要ることを確かめてある
 * 1問は行ごとに / で区切る。数字のないマスは .、島の大きさは 1〜9 は数字、10 以上は a から（logic.js の decode）
 */

export const POOL = {
${body}
};
`);
console.log(`書きました: ${OUT}`);
