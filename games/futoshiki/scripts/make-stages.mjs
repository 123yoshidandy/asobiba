// ステージの作り直し：難しさごとに、シード 1〜80 を手がかり（数字と不等号）の多い順（易しい順）に並べ、まんべんなく10面を選ぶ
// 使い方: node games/futoshiki/scripts/make-stages.mjs > games/futoshiki/public/js/puzzles/futoshiki/stages.js
import { generate } from '../public/js/puzzles/futoshiki/logic.js';

const PER_LEVEL = 10;
const out = {};
for (const difficulty of ['easy', 'normal', 'hard']) {
    const seen = new Set();
    const items = [];
    for (let seed = 1; seed <= 80; seed++) {
        const puzzle = generate(seed, difficulty);
        const key = JSON.stringify(puzzle);
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ seed, clues: puzzle.givens.filter(Boolean).length + puzzle.lt.length });
    }
    // 手がかりの多い順（易しい順）に並べ、全体からまんべんなく10面を選ぶ
    items.sort((a, b) => b.clues - a.clues || a.seed - b.seed);
    out[difficulty] = Array.from({ length: PER_LEVEL }, (_, k) => items[Math.round((k * (items.length - 1)) / (PER_LEVEL - 1))].seed);
}
const body = Object.entries(out).map(([key, seeds]) => `    ${key}: [${seeds.join(', ')}]`).join(',\n');
console.log(`/**
 * ステージ（難しさごとに${PER_LEVEL}面。易しい順）：generate(シード, 難しさ) に渡すシードの並び
 * scripts/make-stages.mjs で作ったもの（手がかり＝数字と不等号の数が、多いものから少ないものまで並ぶように選ぶ）。並びを変えても、(難しさ, シード) が同じならクリア済みの記録は残る
 */

export default {
${body}
};`);
