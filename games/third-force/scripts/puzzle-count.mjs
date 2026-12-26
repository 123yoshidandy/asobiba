/**
 * 詰め戦術の正解を、全部の並び（置ける行数以下）を試して数える
 * 使い方：nice -n 10 node scripts/puzzle-count.mjs [問題の id …]（指定がなければ全問。重いので分けて流してよい）
 */

import { PUZZLES, buildTactic, playPuzzle } from '../public/js/puzzles.js';
import { runBattle } from '../public/js/battle.js';

export function* sequences(n, k) {
    const picks = [];
    function* rec(len) {
        if (picks.length === len) { yield picks.slice(); return; }
        for (let i = 0; i < n; i++) {
            if (picks.includes(i)) continue;
            picks.push(i);
            yield* rec(len);
            picks.pop();
        }
    }
    for (let len = 1; len <= k; len++) yield* rec(len);
}

// 1戦でも負けたら、残りのシードは流さない
export const isSolution = (puzzle, picks) => {
    const tactic = buildTactic(puzzle, picks);
    return puzzle.seeds.every((seed) => runBattle({ seed, tactics: [tactic, puzzle.foe] }).winner === 0);
};

export function countPuzzle(puzzle) {
    let total = 0;
    const solutions = [];
    for (const picks of sequences(puzzle.cards.length, puzzle.slots)) {
        total++;
        if (isSolution(puzzle, picks)) solutions.push(picks);
    }
    return { total, solutions };
}

const permutations = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((rest) => [x, ...rest])));

// 並び順が効くか：いちばん短い正解のカードを並べ替えると、負ける並びがある
export function orderMatters(solutions) {
    const found = new Set(solutions.map(String));
    const min = Math.min(...solutions.map((s) => s.length));
    return solutions.filter((s) => s.length === min).some((s) => permutations(s).some((p) => !found.has(String(p))));
}

if (process.argv[1]?.endsWith('puzzle-count.mjs')) {
    const ids = process.argv.slice(2);
    console.log('番号\tid\t題\t並びの総数\t正解の数\t割合\t順番\t正解の例');
    PUZZLES.forEach((puzzle, n) => {
        if (ids.length > 0 && !ids.includes(puzzle.id)) return;
        const { total, solutions } = countPuzzle(puzzle);
        const sorted = solutions.slice().sort((a, b) => a.length - b.length);
        const example = sorted.slice(0, 6).map((s) => s.join('>')).join(' ') || 'なし';
        const order = solutions.length > 0 && orderMatters(solutions) ? '効く' : '—';
        console.log([n + 1, puzzle.id, puzzle.title, total, solutions.length, `${((solutions.length * 100) / total).toFixed(1)}%`, order, example].join('\t'));
    });
    const bad = PUZZLES.filter((p) => (ids.length === 0 || ids.includes(p.id)) && p.solution.length > 0 && !playPuzzle(p, buildTactic(p, p.solution)).solved);
    if (bad.length > 0) {
        console.log(`solution が正解でない：${bad.map((p) => p.id).join(' ')}`);
        process.exitCode = 1;
    }
}
