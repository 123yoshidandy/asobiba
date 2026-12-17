import { describe, it, expect } from 'vitest';
import {
    generate, buildPuzzle, countSolutions, groupsOf, edgeBetween, edgeEnds, edgeCells, edgeCount, edgesOfGroups, regionsOf, transformPuzzle, SIZES
} from '../public/js/puzzles/double-choco/logic.js';
import doubleChoco from '../public/js/puzzles/double-choco/index.js';
import pool from '../public/js/puzzles/double-choco/pool.js';

// 4×4：白 白 灰 灰 / 灰 灰 白 白 / 白 灰 灰 白 / 灰 白 白 灰
//   A A B B / A B B C / D D E E / D D E E  と分ける答え
const GRID = {
    width: 4, height: 4,
    colors: [0, 0, 1, 1, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 0, 1],
    clues: [[0, 1], [2, 2], [13, 2]]
};
const GROUPS = [[0, 4], [1, 2, 5, 6], [3, 7], [8, 9, 12, 13], [10, 11, 14, 15]];

describe('ダブルチョコのロジック', () => {
    it('辺の番号は、点・辺・マスの間で行き来できる', () => {
        const edges = new Set();
        for (let e = 0; e < edgeCount(GRID); e++) {
            const [x1, y1, x2, y2] = edgeEnds(GRID, e);
            expect(edgeBetween(GRID, x1, y1, x2, y2)).toBe(e);
            expect(edgeBetween(GRID, x2, y2, x1, y1)).toBe(e);
            const [a, b] = edgeCells(GRID, e);
            expect(Math.abs(a - b) === 1 || Math.abs(a - b) === 4).toBe(true);
            edges.add(e);
        }
        expect(edges.size).toBe(24);
        expect(edgeBetween(GRID, 0, 0, 1, 0)).toBe(-1);
        expect(edgeBetween(GRID, 4, 1, 4, 2)).toBe(-1);
    });

    it('正しい分け方で解け、領域は5つ', () => {
        const state = { edges: edgesOfGroups(GRID, GROUPS) };
        expect(doubleChoco.check(GRID, state)).toEqual({ solved: true, errors: [] });
        expect(regionsOf(GRID, state.edges).regions.length).toBe(5);
    });

    it('白と灰色の数がちがう領域・数字と合わない領域はまちがい', () => {
        const edgesAround = (cells) => ({ edges: edgesOfGroups(GRID, [cells, GRID.colors.map((_, i) => i).filter(i => !cells.includes(i))]) });
        const unbalanced = doubleChoco.check(GRID, edgesAround([0, 1, 4]));
        expect(unbalanced.solved).toBe(false);
        expect(unbalanced.errors).toEqual([0, 1, 4]);
        // 「2」のマス 2 を含む、白1・灰色1の領域：数字が白の数より大きい
        expect(doubleChoco.check(GRID, edgesAround([1, 2])).errors).toEqual([1, 2]);
        // 白と灰色が同数でも、数字より白が多い領域は、まだ直せるので赤くしない（分け直せる）
        expect(doubleChoco.check(GRID, edgesAround([0, 1, 4, 5])).errors).toEqual([]);
    });

    it('まだ分けていないうちは、まちがいを出さない', () => {
        expect(doubleChoco.check(GRID, { edges: [] })).toEqual({ solved: false, errors: [] });
    });

    it('領域の中によけいな線があれば、解けたことにならない', () => {
        const stray = edgeBetween(GRID, 0, 1, 1, 1); // 領域 A の中のマスの間（マス 0 と 4）
        const result = doubleChoco.check(GRID, { edges: [...edgesOfGroups(GRID, GROUPS), stray].sort((x, y) => x - y) });
        expect(result.solved).toBe(false);
        expect(result.errors).toEqual([0, 4]);
    });

    it('線は、引く・消すで増減し、入力は状態を書き換えない', () => {
        const state = doubleChoco.initialState(GRID);
        const drawn = doubleChoco.applyInput(GRID, state, { edges: [5, 3], value: 1 });
        expect(drawn.edges).toEqual([3, 5]);
        expect(state.edges).toEqual([]);
        expect(doubleChoco.applyInput(GRID, drawn, { edges: [3], value: 1 })).toBe(drawn);
        expect(doubleChoco.applyInput(GRID, drawn, { edges: [3], value: 0 }).edges).toEqual([5]);
        expect(doubleChoco.applyInput(GRID, drawn, { edges: [999], value: 1 })).toBe(drawn);
    });

    it('解を数える：2×2 の釣り合う分け方は3通り', () => {
        const { count } = countSolutions({ width: 2, height: 2, colors: [0, 1, 1, 0], clues: [] }, 9);
        expect(count).toBe(3);
        // 数字で絞る：マス 0 の数字が 2 なら、全体で1つの領域だけ
        const one = countSolutions({ width: 2, height: 2, colors: [0, 1, 1, 0], clues: [[0, 2]] }, 9);
        expect(one.count).toBe(1);
        expect(groupsOf(one.solutions[0])).toEqual([[0, 1, 2, 3]]);
    });

    it('難しさごとの大きさで、解が1つで、答えの分け方で解ける問題を出す', () => {
        for (const [difficulty, [w, h]] of Object.entries(SIZES)) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.width * puzzle.height).toBe(w * h);
                expect([puzzle.width, puzzle.height].sort()).toEqual([w, h].sort());
                const { count, solutions } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const edges = edgesOfGroups(puzzle, groupsOf(solutions[0]));
                expect(doubleChoco.check(puzzle, { edges }).solved).toBe(true);
            }
        }
    });

    it('同じシードなら同じ問題で、シードで変わる', () => {
        expect(generate(7, 'normal')).toEqual(generate(7, 'normal'));
        const seen = new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(generate(i + 1, 'easy'))));
        expect(seen.size).toBeGreaterThan(6);
    });

    it('問題を回転・反転・白と灰色の入れ替えで変えても、解が1つのまま', () => {
        const base = buildPuzzle(5, 'easy');
        for (let t = 0; t < 16; t++) {
            const moved = transformPuzzle(base, t);
            expect(moved.width * moved.height).toBe(base.width * base.height);
            expect(countSolutions(moved, 2).count).toBe(1);
        }
    });

    it('ヒントは、まちがった線を消してから、領域のふちを引く', () => {
        const puzzle = generate(3, 'easy');
        const answer = doubleChoco.solve(puzzle).solution;
        const wrong = [...Array(edgeCount(puzzle)).keys()].find(e => !answer.edges.includes(e));
        const hint = doubleChoco.hint(puzzle, { edges: [wrong] });
        expect(hint.input).toEqual({ edges: [wrong], value: 0 });
        const first = doubleChoco.hint(puzzle, doubleChoco.initialState(puzzle));
        expect(first.input.value).toBe(1);
        first.input.edges.forEach(e => expect(answer.edges).toContain(e));
    });

    it('作ってある問題は、むずかしいが20問以上あり、どれも解が1つ', () => {
        expect(pool.hard.length).toBeGreaterThanOrEqual(20);
        for (const entry of pool.hard) {
            const puzzle = { width: entry.width, height: entry.height, colors: [...entry.colors].map(Number), clues: entry.clues };
            expect(puzzle.width * puzzle.height).toBe(90);
            expect(countSolutions(puzzle, 2).count).toBe(1);
        }
    }, 60000);
});
