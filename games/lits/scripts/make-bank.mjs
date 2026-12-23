// 問題の作り置き：難しさごとに、解が1つの問題を作って、1行1問（領域の番号の文字列）で標準出力に出す。時間がかかるので、難しさごとに別々に流す
//   node games/lits/scripts/make-bank.mjs gen <easy|normal|hard> <問題の数> [開始シード] > easy.txt
// 流し終わったら、3つのファイルを bank.js にまとめる
//   node games/lits/scripts/make-bank.mjs merge games/lits/public/js/puzzles/lits/bank.js easy.txt normal.txt hard.txt > bank.new
// bank.js を渡すと、今の問題の後ろに足す（並びは変えない）。理屈だけでは解けない問題は、gen の段階で落とす
import fs from 'node:fs';

const [mode, ...args] = process.argv.slice(2);

if (mode === 'gen') {
    // logic.js は bank.js を読むので、merge のとき（bank.js を書き換える最中）は読み込まない
    const { createPuzzle, countSolutions, encodeRegions, deduceShade, judge, SPECS } = await import('../public/js/puzzles/lits/logic.js');
    const { createRandom } = await import('../public/js/random.js');
    const [difficulty, count, start = '1'] = args;
    const spec = SPECS[difficulty];
    if (!spec) throw new Error('難しさは easy・normal・hard');
    const solvable = (puzzle) => {
        const marks = new Array(puzzle.size * puzzle.size).fill(0);
        for (let i = 0; i < marks.length && !judge(puzzle, { marks }).solved; i++) {
            const item = deduceShade(puzzle, marks);
            if (!item) return false;
            marks[item.cell] = 1;
        }
        return judge(puzzle, { marks }).solved;
    };
    const seen = new Set();
    for (let seed = Number(start); seen.size < Number(count); seed++) {
        const puzzle = createPuzzle(createRandom(seed * 7919 + spec.size), spec);
        if (!puzzle || countSolutions(puzzle, 2).count !== 1 || !solvable(puzzle)) continue;
        const text = encodeRegions(puzzle.regions);
        if (seen.has(text)) continue;
        seen.add(text);
        console.log(text);
    }
} else if (mode === 'merge') {
    const bank = {};
    for (const file of args) {
        if (file.endsWith('bank.js')) {
            const source = fs.readFileSync(file, 'utf8');
            for (const [, key, block] of source.matchAll(/(easy|normal|hard): \[([^\]]*)\]/g)) {
                bank[key] = [...new Set([...(bank[key] ?? []), ...[...block.matchAll(/'([0-9a-z]+)'/g)].map(m => m[1])])];
            }
            continue;
        }
        // easy.txt・easy2.txt のように、同じ難しさのファイルが複数あれば、重ならない問題だけを足す
        const name = file.replace(/^.*\//, '').replace(/\..*$/, '').replace(/\d+$/, '');
        const lines = fs.readFileSync(file, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
        bank[name] = [...new Set([...(bank[name] ?? []), ...lines])];
    }
    const body = ['easy', 'normal', 'hard'].map(key => `    ${key}: [\n${bank[key].map(t => `        '${t}'`).join(',\n')}\n    ]`).join(',\n');
    console.log(`/**
 * 作り置きの問題（領域の番号を、1マス1文字で並べたもの）。どれも、解が1つ（test/logic.test.js で確かめる）
 * scripts/make-bank.mjs で作る。並びを変えると、同じシードの問題が変わるので、足すときは後ろに足す
 */

export const BANK = {
${body}
};`);
} else {
    console.error('使い方: gen <難しさ> <数> [シード] / merge <ファイル...>');
    process.exit(1);
}
