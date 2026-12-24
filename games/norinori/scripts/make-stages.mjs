// ステージの作り直し：難しさごとに、シード 1〜60 の問題を「先読みが要る手の数」の少ない順（易しい順）に並べ、まんべんなく10面を選ぶ
// ヒントが理由を示せない（答えを教える）手がある問題は選ばない。出力をそのまま使うと面の番号がまとめて変わる（解いた印がずれる）ので、直すときは該当の番号だけを差し替える
// 使い方: node games/norinori/scripts/make-stages.mjs > games/norinori/public/js/puzzles/norinori/stages.js
import { generate, statusOf, directDeductions } from '../public/js/puzzles/norinori/logic.js';
import norinori from '../public/js/puzzles/norinori/index.js';

const PER_LEVEL = 10;

// 手の重さ：理屈1手で決まる手は 1、先読みが要る手は 4。それでも決まらない手があれば null（選ばない）
function effort(puzzle) {
    let state = norinori.initialState(puzzle);
    let total = 0;
    for (let guard = 0; guard < 400 && !norinori.check(puzzle, state).solved; guard++) {
        const st = statusOf(state.marks);
        const direct = directDeductions(puzzle, st);
        total += direct.length ? 1 : 4;
        const hint = norinori.hint(puzzle, state);
        if (hint.answerOnly) return null;
        state = norinori.applyInput(puzzle, state, hint.input);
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
        const weight = effort(puzzle);
        if (weight !== null) items.push({ seed, effort: weight });
    }
    items.sort((a, b) => a.effort - b.effort || a.seed - b.seed);
    out[difficulty] = Array.from({ length: PER_LEVEL }, (_, k) => items[Math.round((k * (items.length - 1)) / (PER_LEVEL - 1))].seed);
}
const body = Object.entries(out).map(([key, seeds]) => `    ${key}: [${seeds.join(', ')}]`).join(',\n');
console.log(`/**
 * ステージ（難しさごとに${PER_LEVEL}面。易しい順）：generate(シード, 難しさ) に渡すシードの並び
 * scripts/make-stages.mjs で作ったもの（理屈1手で進める手が多い面から、先読みが要る面へ並ぶように選ぶ）。並びを変えても、(難しさ, シード) が同じならクリア済みの記録は残る
 * ヒントが理由を示せない面は入れない。そうなった面は、ほかの面の番号を変えないように、その面の番号だけを差し替えてある
 */

export default {
${body}
};`);
