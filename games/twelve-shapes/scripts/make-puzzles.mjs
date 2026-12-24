// 枠の一覧を作って public/js/puzzles.js に書く（seed を固定しているので、何度流しても同じ）
//   node games/twelve-shapes/scripts/make-puzzles.mjs
// 小さな枠は、使う形を選び直しながら、解ける組だけを残す。大きな枠は決まった形
import fs from 'node:fs';
import { NAMES } from '../public/js/shapes.js';
import { solveNow } from '../public/js/solver.js';
import { createRandom, shuffle } from '../public/js/random.js';

const rand = createRandom(5);
const center8 = [27, 28, 35, 36];

function pick(width, height, seen) {
    const count = width * height / 5;
    for (let i = 0; i < 4000; i++) {
        const pieces = shuffle([...NAMES], rand).slice(0, count);
        const set = NAMES.filter((n) => pieces.includes(n));
        const key = `${width}x${height}:${set.join('')}`;
        if (seen.has(key)) continue;
        if (solveNow(width, height, new Set(), set, 200000).status !== 'found') continue;
        seen.add(key);
        return { width, height, holes: [], pieces: set.join('') };
    }
    throw new Error(`${width}×${height} の組が見つかりません`);
}

const seen = new Set();
const easy = [[3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5], [5, 5], [5, 5], [5, 5], [5, 5], [5, 5]].map(([w, h]) => pick(w, h, seen));
const normal = [[5, 6], [5, 6], [5, 6], [5, 7], [5, 7], [5, 7], [4, 10], [4, 10], [5, 8], [5, 8], [6, 5], [6, 5]].map(([w, h]) => pick(w, h, seen));
const all = NAMES.join('');
const strong = [
    pick(5, 9, seen), pick(5, 10, seen), pick(5, 11, seen),
    { width: 6, height: 10, holes: [], pieces: all },
    { width: 5, height: 12, holes: [], pieces: all },
    { width: 8, height: 8, holes: center8, pieces: all },
    { width: 4, height: 15, holes: [], pieces: all }
];
const levels = { easy, normal, strong };
for (const list of Object.values(levels)) {
    for (const p of list) {
        const result = solveNow(p.width, p.height, new Set(p.holes), [...p.pieces], 50000000);
        if (result.status !== 'found') throw new Error(`解けない枠です ${JSON.stringify(p)}`);
    }
}
const body = Object.entries(levels).map(([name, list]) => `    ${name}: [\n${list.map((p) => `        { width: ${p.width}, height: ${p.height}, holes: [${p.holes.join(', ')}], pieces: '${p.pieces}' }`).join(',\n')}\n    ]`).join(',\n');
fs.writeFileSync(new URL('../public/js/puzzles.js', import.meta.url), `// scripts/make-puzzles.mjs が作る（手で直さない）。どの枠も、解けることを探索で確かめてある\nexport const PUZZLES = {\n${body}\n};\n`);
console.log('ok');
