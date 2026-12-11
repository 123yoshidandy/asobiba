// 問題のプール（public/js/puzzles/double-choco/pool.js）に、解が1つの問題を足す
// 使い方: node scripts/make-pool.mjs <easy|normal|hard> <足す数> [開始シード]
//         node scripts/make-pool.mjs prune   プールの問題のうち、変え方16通りのどれかで解が1つと確かめられないものを除く
// 遊ぶときは変え方がシードで決まるので、16通りすべてで、解が1つと確かめられる問題だけを入れる（探索の順序で、確かめられないことがある）
// 遊ぶときは、プールの問題を回転・反転・白と灰色の入れ替えで変えて出す（logic.js の generate）
// 作るのは時間がかかる（やさしい: 数秒、ふつう・むずかしい: 数十秒〜）ので、ふだんは動かさない
import fs from 'node:fs';
import path from 'node:path';
import { buildPuzzle, countSolutions, transformPuzzle, decodePuzzle, SIZES } from '../public/js/puzzles/double-choco/logic.js';

const stable = (entry) => Array.from({ length: 16 }, (_, t) => t).every(t => countSolutions(transformPuzzle(decodePuzzle(entry), t), 2).count === 1);

const [level, countArg, startArg] = process.argv.slice(2);
if (level !== 'prune' && (!SIZES[level] || !Number(countArg))) {
    console.error('使い方: node scripts/make-pool.mjs <easy|normal|hard> <足す数> [開始シード]');
    process.exit(2);
}
const file = path.join(import.meta.dirname, '..', 'public/js/puzzles/double-choco/pool.js');
const read = async () => (await import(`${file}?t=${Date.now()}`)).default;
const write = (pool) => {
    const lines = Object.entries(pool).map(([key, list]) => `    ${key}: [\n${list.map(p => `        ${JSON.stringify(p)}`).join(',\n')}\n    ]`);
    fs.writeFileSync(file, `// 作ってある問題（scripts/make-pool.mjs が書く。手で直さない）\nexport default {\n${lines.join(',\n')}\n};\n`);
};
if (level === 'prune') {
    const pool = await read();
    for (const key of Object.keys(pool)) {
        const before = pool[key].length;
        pool[key] = pool[key].filter(stable);
        console.log(`${key}: ${before} → ${pool[key].length}`);
    }
    write(pool);
    process.exit(0);
}
const pool = await read();
const seen = new Set(pool[level].map(p => `${p.colors}|${JSON.stringify(p.clues)}`));
let seed = Number(startArg ?? 1000 + pool[level].length * 17);
let added = 0;
while (added < Number(countArg)) {
    const t = Date.now();
    seed++;
    let puzzle;
    try { puzzle = buildPuzzle(seed, level); } catch { continue; }
    const entry = { width: puzzle.width, height: puzzle.height, colors: puzzle.colors.join(''), clues: puzzle.clues };
    if (!stable(entry)) { console.log(`seed ${seed}: 解が1つと確かめられない向きがある`); continue; }
    const key = `${entry.colors}|${JSON.stringify(entry.clues)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pool[level].push(entry);
    write(pool);
    added++;
    console.log(`${level} seed ${seed}: 数字 ${puzzle.clues.length}、${Date.now() - t}ms（${pool[level].length} 問目）`);
}
