import masyu from '../public/js/puzzles/masyu/index.js';
import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvesByLogic, geometry, isSolution, pearlProblems, SIZES, NONE, WHITE, BLACK } from '../public/js/puzzles/masyu/logic.js';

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

describe('ましゅのロジック', () => {
    it('盤面の形：辺の数と、マスから出る辺（上・右・下・左）', () => {
        const geo = geometry(3, 2);
        // 横の辺 2×2 本と、縦の辺 1×3 本
        expect(geo.edgeCount).toBe(7);
        expect(geo.cellEdges[0]).toEqual([-1, 0, 4, -1]);
        expect(geo.cellEdges[4]).toEqual([5, 3, -1, 2]);
        expect(geo.far[0][1]).toBe(1);
    });

    it('白丸はまっすぐ通り、黒丸は曲がる。1つの輪でなければ解でない', () => {
        const pearls = (list) => list.reduce((acc, [cell, kind]) => { acc[cell] = kind; return acc; }, new Array(9).fill(NONE));
        // 3×3 の外まわり：辺の真ん中のマス（1）はまっすぐ、角（0）は曲がり。白丸の前後（0 と 2）は曲がっている
        expect(isSolution({ width: 3, height: 3, pearls: pearls([[1, WHITE], [0, NONE]]) }, ring3())).toBe(true);
        // 角（0）の黒丸：曲がり、前後のマス（1 と 3）はまっすぐ
        expect(isSolution({ width: 3, height: 3, pearls: pearls([[0, BLACK]]) }, ring3())).toBe(true);
        // 辺の真ん中（1）の黒丸はまっすぐ通るので、だめ
        expect(isSolution({ width: 3, height: 3, pearls: pearls([[1, BLACK]]) }, ring3())).toBe(false);
        // 角に白丸（曲がっているので、だめ）
        expect(isSolution({ width: 3, height: 3, pearls: pearls([[0, WHITE]]) }, ring3())).toBe(false);
        // 丸を通らない輪はだめ
        expect(isSolution({ width: 3, height: 3, pearls: pearls([[4, WHITE]]) }, ring3())).toBe(false);
    });

    it('合わなくなった丸を見つける', () => {
        // 3×3 の真ん中の白丸を曲がって通る・黒丸をまっすぐ通る
        const geo = geometry(3, 3);
        const lines = new Array(geo.edgeCount).fill(0);
        lines[geo.cellEdges[4][1]] = 1;
        lines[geo.cellEdges[4][2]] = 1;
        const white = { width: 3, height: 3, pearls: [0, 0, 0, 0, WHITE, 0, 0, 0, 0] };
        expect(pearlProblems(white, lines)).toEqual([4]);
        lines[geo.cellEdges[4][2]] = 0;
        lines[geo.cellEdges[4][3]] = 1;
        const black = { width: 3, height: 3, pearls: [0, 0, 0, 0, BLACK, 0, 0, 0, 0] };
        expect(pearlProblems(black, lines)).toEqual([4]);
        expect(pearlProblems(white, lines)).toEqual([]);
    });

    it('難しさごとの大きさで、解が1つの問題を作る（やさしいは理屈だけで解ける）', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            for (const seed of [3, 11]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.width).toBe(size);
                expect(puzzle.pearls).toHaveLength(size * size);
                expect(puzzle.pearls.some(Boolean)).toBe(true);
                expect(countSolutions(puzzle, 2).count).toBe(1);
                if (difficulty === 'easy') expect(solvesByLogic(puzzle)).toBe(true);
            }
        }
    });
});

describe('ヒントは、× を付ける手を示さない', () => {
    it('線（か黒マス）の手だけで、最後まで解ける', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = masyu.generate(7, difficulty);
            let state = masyu.initialState(puzzle);
            for (let i = 0; i < 400 && !masyu.check(puzzle, state).solved; i++) {
                const { input } = masyu.hint(puzzle, state);
                expect(input.value).not.toBe(2);
                state = masyu.applyInput(puzzle, state, input);
            }
            expect(masyu.check(puzzle, state).solved).toBe(true);
        }
    });
});

describe('輪が閉じたのに解けていないとき', () => {
    it('check：輪と理由を知らせる', () => {
        const puzzle = { width: 3, height: 3, pearls: [0, 0, 0, 0, 0, 0, 0, 0, 1] };
        const geo = geometry(3, 3);
        const loop = [[0, 1], [1, 4], [4, 3], [3, 0]].map(([a, b]) => geo.vertexEdges[a].find(edge => geo.edgeEnds[edge].includes(b)));
        const state = masyu.initialState(puzzle);
        loop.forEach(edge => { state.edges[edge] = 1; });
        const { solved, errors } = masyu.check(puzzle, state);
        expect(solved).toBe(false);
        expect(errors.filter(x => x.kind === 'loop').map(x => x.index).sort((a, b) => a - b)).toEqual(loop.slice().sort((a, b) => a - b));
        expect(errors.some(x => x.kind === 'reason')).toBe(true);
    });
});
