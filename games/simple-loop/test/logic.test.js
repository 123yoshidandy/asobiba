import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvesByLogic, geometry, evaluate, SIZES } from '../public/js/puzzles/simple-loop/logic.js';
import simpleLoop from '../public/js/puzzles/simple-loop/index.js';

// マスの並び（輪）を、線の辺の配列にする
const loopOf = (width, height, ring) => {
    const geo = geometry(width, height);
    const lines = new Array(geo.edgeCount).fill(0);
    ring.forEach((cell, i) => {
        const next = ring[(i + 1) % ring.length];
        lines[geo.vertexEdges[cell].find(edge => geo.edgeEnds[edge].includes(next))] = 1;
    });
    return lines;
};
const RING3 = [0, 1, 2, 5, 8, 7, 6, 3];

describe('シンプルループのロジック', () => {
    it('盤面の形：辺の数と、マスから出る辺・となりのマス（上・右・下・左）', () => {
        const geo = geometry(3, 2);
        // 横の辺 2×2 本と、縦の辺 1×3 本
        expect(geo.edgeCount).toBe(7);
        expect(geo.cellEdges[0]).toEqual([-1, 0, 4, -1]);
        expect(geo.cellEdges[4]).toEqual([5, 3, -1, 2]);
        expect(geo.next[0]).toEqual([-1, 1, 3, -1]);
    });

    it('黒マス以外のすべてのマスを通る、1つの輪だけが解', () => {
        // 真ん中（4）が黒マスで、まわり8マスを1周する
        const puzzle = { width: 3, height: 3, blocks: [4] };
        expect(evaluate(puzzle, loopOf(3, 3, RING3))).toBe(true);
        // 輪が途切れていれば解でない
        const open = loopOf(3, 3, RING3);
        open[0] = 0;
        expect(evaluate(puzzle, open)).toBe(false);
        // 黒マスを線が通ってはいけない
        expect(evaluate({ width: 3, height: 3, blocks: [0] }, loopOf(3, 3, RING3))).toBe(false);
        // 通らないマスがあってはいけない（左上の 2×2 だけの輪）
        expect(evaluate({ width: 3, height: 3, blocks: [6, 7, 8] }, loopOf(3, 3, [0, 1, 4, 3]))).toBe(false);
    });

    it('輪が2つに分かれていれば解でない', () => {
        const puzzle = { width: 5, height: 2, blocks: [2, 7] };
        const lines = loopOf(5, 2, [0, 1, 6, 5]).map((v, i) => v || loopOf(5, 2, [3, 4, 9, 8])[i]);
        expect(evaluate(puzzle, lines)).toBe(false);
        expect(simpleLoop.check(puzzle, { edges: lines.map(v => (v ? 1 : 0)) }).errors.map(x => x.kind)).toContain('loop');
    });

    it('難しさごとの大きさで、解が1つの問題を作る（やさしいは理屈だけで解ける、むずかしいは場合分けがいる）', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            for (const seed of [3, 11, 25]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.width).toBe(size);
                expect(puzzle.blocks.length).toBeGreaterThan(0);
                expect(puzzle.blocks).toEqual([...puzzle.blocks].sort((a, b) => a - b));
                expect(countSolutions(puzzle, 2).count).toBe(1);
                if (difficulty === 'easy') expect(solvesByLogic(puzzle)).toBe(true);
                if (difficulty === 'hard') expect(solvesByLogic(puzzle)).toBe(false);
            }
        }
    });

    it('同じシードからは同じ問題になる', () => {
        expect(generate(7, 'hard')).toEqual(generate(7, 'hard'));
        expect(generate(7, 'normal')).not.toEqual(generate(8, 'normal'));
    });

    it('答えは、黒マスを通らず、白マスすべてを通る', () => {
        const puzzle = generate(5, 'normal');
        const { solution } = simpleLoop.solve(puzzle);
        const geo = geometry(puzzle.width, puzzle.height);
        const degree = new Array(geo.cellCount).fill(0);
        solution.edges.forEach((v, edge) => { if (v === 1) geo.edgeEnds[edge].forEach(cell => { degree[cell]++; }); });
        for (let cell = 0; cell < geo.cellCount; cell++) expect(degree[cell]).toBe(puzzle.blocks.includes(cell) ? 0 : 2);
        expect(simpleLoop.check(puzzle, solution).solved).toBe(true);
    });

    it('印：黒マスにつながる辺には付かない。同じ印を重ねても状態は変わらない', () => {
        const puzzle = { width: 3, height: 3, blocks: [4] };
        const geo = geometry(3, 3);
        const state = simpleLoop.initialState(puzzle);
        expect(simpleLoop.applyInput(puzzle, state, { edges: [geo.vertexEdges[4][0]], value: 1 })).toBe(state);
        const free = geo.vertexEdges[0][0];
        const marked = simpleLoop.applyInput(puzzle, state, { edges: [free], value: 1 });
        expect(marked.edges[free]).toBe(1);
        expect(simpleLoop.applyInput(puzzle, marked, { edges: [free], value: 1 })).toBe(marked);
        expect(simpleLoop.applyInput(puzzle, marked, { edges: [free], value: 0 }).edges[free]).toBe(0);
    });

    it('まちがい：線が3本出るマスと、すべてを通らずに閉じた輪を知らせる', () => {
        const puzzle = { width: 3, height: 3, blocks: [] };
        const geo = geometry(3, 3);
        const state = simpleLoop.initialState(puzzle);
        const three = simpleLoop.applyInput(puzzle, state, { edges: geo.vertexEdges[4].slice(0, 3), value: 1 });
        expect(simpleLoop.check(puzzle, three).errors).toEqual([{ kind: 'vertex', index: 4 }]);
        expect(simpleLoop.check(puzzle, state).errors).toEqual([]);
    });
});

describe('ヒントは、× を付ける手を示さない', () => {
    it('線（か黒マス）の手だけで、最後まで解ける', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = simpleLoop.generate(7, difficulty);
            let state = simpleLoop.initialState(puzzle);
            for (let i = 0; i < 400 && !simpleLoop.check(puzzle, state).solved; i++) {
                const { input } = simpleLoop.hint(puzzle, state);
                expect(input.value).not.toBe(2);
                state = simpleLoop.applyInput(puzzle, state, input);
            }
            expect(simpleLoop.check(puzzle, state).solved).toBe(true);
        }
    });
});

describe('ヒントの理由にした ×', () => {
    it('光らせる × は、盤にない辺で、答えでも線にならない。理由の文にも出る', () => {
        let shown = 0;
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = simpleLoop.generate(3, difficulty);
            const answer = simpleLoop.solve(puzzle).solution;
            let state = simpleLoop.initialState(puzzle);
            for (let i = 0; i < 400 && !simpleLoop.check(puzzle, state).solved; i++) {
                const hint = simpleLoop.hint(puzzle, state);
                const crosses = hint.cells.filter(x => x.k === 'x');
                for (const { i: edge } of crosses) {
                    expect(state.edges[edge]).toBe(0);
                    expect(answer.edges[edge]).toBe(2);
                }
                expect(hint.message.includes('色の ×')).toBe(crosses.length > 0);
                shown += crosses.length;
                state = simpleLoop.applyInput(puzzle, state, hint.input);
            }
        }
        expect(shown).toBeGreaterThan(0);
    });
});
