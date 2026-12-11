// ステージの作り直し：難しさごとに、シード 1〜60 の問題を「先読みが要る手の数」の少ない順（易しい順）に並べ、まんべんなく10面を選ぶ
// 使い方: node games/slant/scripts/make-stages.mjs > games/slant/public/js/puzzles/slant/stages.js
import { generate, nextDeduction, lookaheadDeduction } from '../public/js/puzzles/slant/logic.js';
import slant from '../public/js/puzzles/slant/index.js';

const PER_LEVEL = 10;

// 手の重さ：理屈1手で決まる手は 1、先読みが要る手は 4、それでも決まらない手は 10
function effort(puzzle) {
    let state = slant.initialState(puzzle);
    let total = 0;
    for (let guard = 0; guard < 400 && !slant.check(puzzle, state).solved; guard++) {
        total += nextDeduction(puzzle, state.cells) ? 1 : lookaheadDeduction(puzzle, state.cells) ? 4 : 10;
        state = slant.applyInput(puzzle, state, slant.hint(puzzle, state).input);
    }
    return total;
}

const out = {};
for (const difficulty of ['easy', 'normal', 'hard']) {
    const seen = new Set();
    const items = [];
    for (let seed = 1; seed <= 60; seed++) {
        const puzzle = generate(seed, difficulty);
        const key = JSON.stringify(puzzle);
        if (seen.has(key)) continue;
        seen.add(key);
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
