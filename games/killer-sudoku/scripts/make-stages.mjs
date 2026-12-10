// ステージの作り直し：難しさごとに、シード 1〜60 を手がかり（数字の数とケージの数）の多い順（易しい順）に並べ、まんべんなく10面を選ぶ
// 使い方: node games/killer-sudoku/scripts/make-stages.mjs > games/killer-sudoku/public/js/puzzles/killer-sudoku/stages.js
import { generate } from '../public/js/puzzles/killer-sudoku/logic.js';

const PER_LEVEL = 10;
const out = {};
for (const difficulty of ['easy', 'normal', 'hard']) {
    const seen = new Set();
    const items = [];
    for (let seed = 1; seed <= 60; seed++) {
        const puzzle = generate(seed, difficulty);
        const key = JSON.stringify(puzzle);
        if (seen.has(key)) continue;
        seen.add(key);
        // ケージが小さい（数が多い）ほど、また数字が多いほど易しい
        items.push({ seed, clues: puzzle.givens.filter(Boolean).length * 2 + puzzle.cages.length });
    }
    items.sort((a, b) => b.clues - a.clues || a.seed - b.seed);
    out[difficulty] = Array.from({ length: PER_LEVEL }, (_, k) => items[Math.round((k * (items.length - 1)) / (PER_LEVEL - 1))].seed);
}
const body = Object.entries(out).map(([key, seeds]) => `    ${key}: [${seeds.join(', ')}]`).join(',\n');
console.log(`/**
 * ステージ（難しさごとに${PER_LEVEL}面。易しい順）：generate(シード, 難しさ) に渡すシードの並び
 * scripts/make-stages.mjs で作ったもの（数字とケージの多いものから少ないものまで並ぶように選ぶ）。並びを変えても、(難しさ, シード) が同じならクリア済みの記録は残る
 */

export default {
${body}
};`);
