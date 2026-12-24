// 問題のプール（public/js/puzzles/double-choco/pool.js）に、解が1つの問題を足す
// 使い方: node scripts/make-pool.mjs <easy|normal|hard> <目標の数> [上限の秒数] [開始シード]
//           目標の数になるか、上限の秒数を過ぎるまで足す（1問できるたびにファイルに書くので、途中で止めてもよい）
//         node scripts/make-pool.mjs check   プールの全部の問題が決まりどおりかを確かめる（まちがいがあれば終了コード1）
// 遊ぶときは、プールの問題を回転・反転・白と灰色の入れ替えで変えて出す（logic.js の generate）。変えると同じになる問題は足さない
// むずかしいは1問に数十秒かかることがあるので、ふだんは動かさない
import fs from 'node:fs';
import path from 'node:path';
import { buildPuzzle, countSolutions, groupsOf, edgesOfGroups, inspect, transformPuzzle, decodePuzzle, SIZES } from '../public/js/puzzles/double-choco/logic.js';

const TRANSFORMS = Array.from({ length: 16 }, (_, t) => t);
const encode = (puzzle) => ({ width: puzzle.width, height: puzzle.height, colors: puzzle.colors.join(''), clues: puzzle.clues });
// 変え方16通りのうち、文字列の並びでいちばん前のもの（同じ問題かどうかの目印）
const keyOf = (entry) => TRANSFORMS.map(t => JSON.stringify(encode(transformPuzzle(decodePuzzle(entry), t)))).sort()[0];
// 変え方16通りのどれでも、解が1つで、その答えが判定を通るか
const valid = (entry) => TRANSFORMS.every(t => {
    const puzzle = transformPuzzle(decodePuzzle(entry), t);
    const { count, solutions } = countSolutions(puzzle, 2);
    return count === 1 && inspect(puzzle, edgesOfGroups(puzzle, groupsOf(solutions[0]))).solved;
});

const [level, countArg, secondsArg, startArg] = process.argv.slice(2);
if (level !== 'check' && (!SIZES[level] || !Number(countArg))) {
    console.error('使い方: node scripts/make-pool.mjs <easy|normal|hard> <目標の数> [上限の秒数] [開始シード]');
    process.exit(2);
}
const file = path.join(import.meta.dirname, '..', 'public/js/puzzles/double-choco/pool.js');
const pool = (await import(file)).default;
const write = () => {
    const lines = Object.entries(pool).map(([key, list]) => `    ${key}: [${list.length ? `\n${list.map(p => `        ${JSON.stringify(p)}`).join(',\n')}\n    ` : ''}]`);
    fs.writeFileSync(file, `// 作ってある問題（scripts/make-pool.mjs が書く。手で直さない）\nexport default {\n${lines.join(',\n')}\n};\n`);
};
if (level === 'check') {
    let bad = 0;
    for (const [key, list] of Object.entries(pool)) {
        const wrong = list.filter(entry => !valid(entry)).length + list.length - new Set(list.map(keyOf)).size;
        bad += wrong;
        console.log(`${key}: ${list.length} 問、だめなもの ${wrong}`);
    }
    process.exit(bad ? 1 : 0);
}
const until = Date.now() + (Number(secondsArg) || Infinity) * 1000;
const seen = new Set(pool[level].map(keyOf));
let seed = Number(startArg ?? 1000 + pool[level].length * 1000);
while (pool[level].length < Number(countArg) && Date.now() < until) {
    const started = Date.now();
    seed++;
    let puzzle;
    try { puzzle = buildPuzzle(seed, level, { attempts: 300 }); } catch { continue; }
    const entry = encode(puzzle);
    const key = keyOf(entry);
    if (seen.has(key) || !valid(entry)) continue;
    seen.add(key);
    pool[level].push(entry);
    write();
    console.log(`${level} seed ${seed}: 数字 ${puzzle.clues.length}、${Date.now() - started}ms（${pool[level].length} 問目）`);
}
