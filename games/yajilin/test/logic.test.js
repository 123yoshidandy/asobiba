import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvesByLogic, geometry, evaluate, SIZES } from '../public/js/puzzles/yajilin/logic.js';
import yajilin from '../public/js/puzzles/yajilin/index.js';

// 3×3 の外まわり（8マス）：まわりの8本の辺を線にする
const ring3 = () => {
    const geo = geometry(3, 3);
    const lines = new Array(geo.edgeCount).fill(0);
    const cells = [0, 1, 2, 5, 8, 7, 6, 3];
    cells.forEach((cell, i) => {
        const next = cells[(i + 1) % cells.length];
        lines[geo.vertexEdges[cell].find(edge => geo.edgeEnds[edge].includes(next))] = 1;
    });
    return lines;
};

describe('ヤジリンのロジック', () => {
    it('盤面の形：辺の数と、マスから出る辺・となりのマス（上・右・下・左）', () => {
        const geo = geometry(3, 2);
        // 横の辺 2×2 本と、縦の辺 1×3 本
        expect(geo.edgeCount).toBe(7);
        expect(geo.cellEdges[0]).toEqual([-1, 0, 4, -1]);
        expect(geo.cellEdges[4]).toEqual([5, 3, -1, 2]);
        expect(geo.next[0]).toEqual([-1, 1, 3, -1]);
    });

    it('黒マスは、線の通らないマス。となり合わず、矢印の数と合い、1つの輪になっていれば解', () => {
        const geo = geometry(3, 3);
        const loopOf = (ring) => {
            const lines = new Array(geo.edgeCount).fill(0);
            ring.forEach((cell, i) => {
                const next = ring[(i + 1) % ring.length];
                lines[geo.vertexEdges[cell].find(edge => geo.edgeEnds[edge].includes(next))] = 1;
            });
            return lines;
        };
        // 真ん中（4）が黒マスで、まわりを1周する。矢印のマスはない
        expect(evaluate({ width: 3, height: 3, clues: [] }, ring3()).ok).toBe(true);
        // 上の行をすべてヒント（下向き）にして、下の2行（6マス）のまわりを1周する。黒マスはない
        const rows = (n) => ({ width: 3, height: 3, clues: [[0, 2, n], [1, 2, 0], [2, 2, 0]] });
        const lines = loopOf([3, 4, 5, 8, 7, 6]);
        expect(evaluate(rows(0), lines).ok).toBe(true);
        // 数字が合わなければ解でない
        expect(evaluate(rows(1), lines).ok).toBe(false);
        // 線が1つの輪でなければ解でない（外まわりの一部だけ）
        const open = ring3();
        open[0] = 0;
        expect(evaluate({ width: 3, height: 3, clues: [] }, open).ok).toBe(false);
        // ヒントのマスを線が通ってはいけない
        expect(evaluate({ width: 3, height: 3, clues: [[0, 1, 0]] }, ring3()).ok).toBe(false);
    });

    it('黒マスがとなり合う配置は解でない', () => {
        // 3×1 の外まわりは作れないので、3×3 の左上の 2×2 を輪にして、残り5マスを黒にする（となり合う）
        const geo = geometry(3, 3);
        const lines = new Array(geo.edgeCount).fill(0);
        const ring = [0, 1, 4, 3];
        ring.forEach((cell, i) => {
            const next = ring[(i + 1) % ring.length];
            lines[geo.vertexEdges[cell].find(edge => geo.edgeEnds[edge].includes(next))] = 1;
        });
        expect(evaluate({ width: 3, height: 3, clues: [] }, lines).ok).toBe(false);
    });

    it('難しさごとの大きさで、解が1つの問題を作る（やさしいは理屈だけで解ける）', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            for (const seed of [3, 11]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.width).toBe(size);
                expect(puzzle.clues.length).toBeGreaterThan(0);
                expect(countSolutions(puzzle, 2).count).toBe(1);
                if (difficulty === 'easy') expect(solvesByLogic(puzzle)).toBe(true);
            }
        }
    });

    it('答えには黒マスがあり、ヒントの矢印の数字と合う', () => {
        const puzzle = generate(5, 'normal');
        const { solution } = yajilin.solve(puzzle);
        expect(solution.cells.some(v => v === 1)).toBe(true);
        const geo = geometry(puzzle.width, puzzle.height);
        for (const [cell, dir, n] of puzzle.clues) {
            let count = 0;
            for (let at = geo.next[cell][dir]; at >= 0; at = geo.next[at][dir]) count += solution.cells[at];
            expect(count).toBe(n);
        }
    });

    it('印：ヒントのマスには印も線も付かない。黒 → 点 → なし の順は入力しだい', () => {
        const puzzle = generate(5, 'easy');
        const clueCell = puzzle.clues[0][0];
        const state = yajilin.initialState(puzzle);
        expect(yajilin.applyInput(puzzle, state, { cells: [clueCell], cellValue: 1 })).toBe(state);
        const geo = geometry(puzzle.width, puzzle.height);
        expect(yajilin.applyInput(puzzle, state, { edges: [geo.vertexEdges[clueCell][0]], value: 1 })).toBe(state);
        const free = [...Array(geo.cellCount).keys()].find(cell => !puzzle.clues.some(([c]) => c === cell));
        const marked = yajilin.applyInput(puzzle, state, { cells: [free], cellValue: 1 });
        expect(marked.cells[free]).toBe(1);
        expect(state.cells[free]).toBe(0);
    });

    it('check：黒マスのとなり合い・数字より多い黒マスを、まちがいとして返す', () => {
        const puzzle = { width: 5, height: 2, clues: [[0, 1, 1]] };
        const state = yajilin.initialState(puzzle);
        const mark = (cells) => cells.reduce((s, cell) => yajilin.applyInput(puzzle, s, { cells: [cell], cellValue: 1 }), state);
        expect(yajilin.check(puzzle, mark([2, 4])).errors).toEqual([{ kind: 'clue', index: 0 }]);
        expect(yajilin.check(puzzle, mark([2, 3])).errors.map(x => x.kind)).toContain('cell');
        expect(yajilin.check(puzzle, mark([2])).errors).toEqual([]);
    });
});

describe('ヒントは、× を付ける手を示さない', () => {
    it('線（か黒マス）の手だけで、最後まで解ける', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = yajilin.generate(7, difficulty);
            let state = yajilin.initialState(puzzle);
            for (let i = 0; i < 400 && !yajilin.check(puzzle, state).solved; i++) {
                const { input } = yajilin.hint(puzzle, state);
                expect(input.value).not.toBe(2);
                state = yajilin.applyInput(puzzle, state, input);
            }
            expect(yajilin.check(puzzle, state).solved).toBe(true);
        }
    });
});

describe('ヒントの × の候補', () => {
    it('理由のマスの辺で、盤にない × を一緒に渡し、文がそれを指すときは必ずある', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = yajilin.generate(7, difficulty);
            const answer = yajilin.solve(puzzle).solution;
            let state = yajilin.initialState(puzzle);
            for (let i = 0; i < 400 && !yajilin.check(puzzle, state).solved; i++) {
                const { input, cells, message } = yajilin.hint(puzzle, state);
                const crosses = cells.filter(x => x.k === 'x');
                expect(message).not.toContain('undefined');
                expect(message.includes('色の ×')).toBe(crosses.length > 0);
                crosses.forEach(({ i: edge }) => {
                    expect(answer.edges[edge]).not.toBe(1);
                    expect(state.edges[edge]).toBe(0);
                });
                state = yajilin.applyInput(puzzle, state, input);
            }
            expect(yajilin.check(puzzle, state).solved).toBe(true);
        }
    });
});

describe('輪が閉じたのに解けていないとき', () => {
    it('check：輪と理由を知らせる', () => {
        const puzzle = { width: 3, height: 3, clues: [[8, 0, 0]] };
        const geo = geometry(3, 3);
        const loop = [[0, 1], [1, 4], [4, 3], [3, 0]].map(([a, b]) => geo.vertexEdges[a].find(edge => geo.edgeEnds[edge].includes(b)));
        const state = yajilin.initialState(puzzle);
        loop.forEach(edge => { state.edges[edge] = 1; });
        const { solved, errors } = yajilin.check(puzzle, state);
        expect(solved).toBe(false);
        expect(errors.filter(x => x.kind === 'loop').map(x => x.index).sort((a, b) => a - b)).toEqual(loop.slice().sort((a, b) => a - b));
        expect(errors.some(x => x.kind === 'reason')).toBe(true);
    });
});
