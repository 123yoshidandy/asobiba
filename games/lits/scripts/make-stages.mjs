// ステージの作り直し：難しさごとに、作り置きの問題（向きを変えないシード 1〜N-1）を「理屈の重さ」の軽い順（易しい順）に並べ、まんべんなく10面を選ぶ
// 使い方: node games/lits/scripts/make-stages.mjs > games/lits/public/js/puzzles/lits/stages.js
import { generate, bankSize, deduceShade, solutionShaded } from '../public/js/puzzles/lits/logic.js';
import lits from '../public/js/puzzles/lits/index.js';

const PER_LEVEL = 10;
const WEIGHT = [1, 2, 3, 6];

// 手の重さ：その領域だけで決まる手は 1、となりとの関係は 2、つながりは 3、先読みは 6、それでも決まらない手は 12
function effort(puzzle) {
    let state = lits.initialState(puzzle);
    let total = 0;
    for (let guard = 0; guard < 200 && !lits.check(puzzle, state).solved; guard++) {
        const item = deduceShade(puzzle, state.marks);
        total += item ? WEIGHT[item.level] : 12;
        state = lits.applyInput(puzzle, state, lits.hint(puzzle, state).input);
    }
    return total;
}

const out = {};
for (const difficulty of ['easy', 'normal', 'hard']) {
    const items = [];
    for (let seed = 1; seed < bankSize(difficulty); seed++) {
        const puzzle = generate(seed, difficulty);
        if (!solutionShaded(puzzle)) continue;
        items.push({ seed, effort: effort(puzzle) });
    }
    items.sort((a, b) => a.effort - b.effort || a.seed - b.seed);
    out[difficulty] = Array.from({ length: PER_LEVEL }, (_, k) => items[Math.round((k * (items.length - 1)) / (PER_LEVEL - 1))].seed);
}
const body = Object.entries(out).map(([key, seeds]) => `    ${key}: [${seeds.join(', ')}]`).join(',\n');
console.log(`/**
 * ステージ（難しさごとに${PER_LEVEL}面。易しい順）：generate(シード, 難しさ) に渡すシードの並び
 * scripts/make-stages.mjs で作ったもの（理屈1手で進める手が多い面から、先読みが要る面へ並ぶように選ぶ）。並びを変えても、(難しさ, シード) が同じならクリア済みの記録は残る
 */

export default {
${body}
};`);
