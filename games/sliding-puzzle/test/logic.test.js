import { describe, it, expect } from 'vitest';
import {
    goalTiles, isSolvable, validPuzzle, generate, manhattan, isGoal, tilesAfter, chainMoves, cellForDirection,
    optimalPath, stagedPath, solveTiles, pathFrom, neighbors, SIZES, MIN_DISTANCE
} from '../public/js/puzzles/sliding-puzzle/logic.js';
import slidingPuzzle from '../public/js/puzzles/sliding-puzzle/index.js';
import { createRandom } from '../public/js/random.js';

// 手（動かしたタイルのマス）を順に当てる。反則の手なら投げる
const play = (size, tiles, path) => {
    const t = tiles.slice();
    for (const cell of path) {
        const blank = t.indexOf(0);
        if (!neighbors(size, blank).includes(cell)) throw new Error(`反則の手: ${cell}`);
        t[blank] = t[cell];
        t[cell] = 0;
    }
    return t;
};

describe('スライドパズルのロジック', () => {
    it('難しさの盤は、やさしい 3×3・ふつう 4×4・むずかしい 5×5', () => {
        expect(SIZES).toEqual({ easy: 3, normal: 4, hard: 5 });
        expect(goalTiles(3)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 0]);
        expect(goalTiles(4).slice(-3)).toEqual([14, 15, 0]);
    });

    it('解けるかどうかは、転倒数の偶奇で決まる（幅が奇数・偶数の両方）', () => {
        for (const size of [3, 4, 5]) {
            expect(isSolvable(size, goalTiles(size))).toBe(true);
            // 最後の2枚の入れ替え（15 パズルの有名な解けない盤）
            const swapped = goalTiles(size);
            [swapped[size * size - 3], swapped[size * size - 2]] = [swapped[size * size - 2], swapped[size * size - 3]];
            expect(isSolvable(size, swapped)).toBe(false);
            expect(validPuzzle({ size, tiles: swapped })).toBe(false);
        }
        // 空きマスを動かすと、解ける並びは解ける並びのまま（4×4 で行をまたぐ動きも）
        const start = goalTiles(4);
        const moved = play(4, start, [11, 7, 6, 10, 14, 13, 9, 5]);
        expect(isSolvable(4, moved)).toBe(true);
        expect(validPuzzle({ size: 4, tiles: [1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0] })).toBe(false);
        expect(validPuzzle({ size: 3, tiles: [1, 2, 3] })).toBe(false);
    });

    it('作る問題は、いつも解けて、ほぼ並んだ盤ではなく、同じシードなら同じ', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            for (let seed = 1; seed <= 40; seed++) {
                const puzzle = generate(seed * 977, difficulty);
                expect(puzzle.size).toBe(size);
                expect(validPuzzle(puzzle)).toBe(true);
                expect(isGoal(size, puzzle.tiles)).toBe(false);
                expect(manhattan(size, puzzle.tiles)).toBeGreaterThanOrEqual(MIN_DISTANCE[difficulty]);
                expect(generate(seed * 977, difficulty)).toEqual(puzzle);
            }
        }
    });

    it('タイルを押すと、空きマスにすべり込む。同じ行・列なら、間のタイルもまとめて動く。動かせないタイルは何も変わらない', () => {
        const puzzle = { size: 3, tiles: [1, 2, 3, 4, 5, 6, 0, 7, 8] };
        const start = slidingPuzzle.initialState(puzzle);
        expect(slidingPuzzle.applyInput(puzzle, start, { cell: 7 }).moves).toEqual([7]);
        // 8 を押すと、7 と 8 の2枚が動く（空きマスに近い 7 のマスから）
        const chain = slidingPuzzle.applyInput(puzzle, start, { cell: 8 });
        expect(chain.moves).toEqual([7, 8]);
        expect(tilesAfter(puzzle, chain.moves)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 0]);
        expect(slidingPuzzle.check(puzzle, chain)).toEqual({ solved: true, errors: [] });
        // 縦のまとめ動き
        const column = { size: 3, tiles: [1, 2, 3, 0, 5, 6, 4, 7, 8] };
        expect(chainMoves(3, column.tiles, 6)).toEqual([6]);
        expect(chainMoves(3, [0, 2, 3, 1, 5, 6, 4, 7, 8], 6)).toEqual([3, 6]);
        // 動かせない（空きマスと別の行・列／空きマスそのもの／盤の外・おかしな値）
        for (const cell of [1, 2, 4, 5, 6, -1, 99, '3', null, 1.5]) {
            expect(slidingPuzzle.applyInput(puzzle, start, { cell }), `cell ${cell}`).toBe(start);
        }
    });

    it('矢印キーの入力は、タイルが動く向き。盤の外へは動かない', () => {
        const tiles = [1, 2, 3, 4, 5, 6, 7, 0, 8];
        expect(cellForDirection(3, tiles, 'right')).toBe(6); // 左のタイルが右へ動く
        expect(cellForDirection(3, tiles, 'left')).toBe(8);
        expect(cellForDirection(3, tiles, 'down')).toBe(4); // 上のタイルが下へ動く
        expect(cellForDirection(3, tiles, 'up')).toBe(-1); // 下に行がない
        expect(cellForDirection(3, tiles, 'x')).toBe(-1);
        const puzzle = { size: 3, tiles };
        const start = slidingPuzzle.initialState(puzzle);
        expect(slidingPuzzle.applyInput(puzzle, start, { dir: 'left' }).moves).toEqual([8]);
        expect(slidingPuzzle.applyInput(puzzle, start, { dir: 'up' })).toBe(start);
    });

    it('反則の手を含む状態・おかしな問題は、並んだことにならない', () => {
        const puzzle = { size: 3, tiles: [1, 2, 3, 4, 5, 6, 7, 0, 8] };
        expect(tilesAfter(puzzle, [0])).toBeNull();
        expect(tilesAfter(puzzle, [8, 8])).toBeNull();
        expect(slidingPuzzle.check(puzzle, { moves: [4] }).solved).toBe(false);
        expect(slidingPuzzle.check({ size: 3, tiles: [2, 1, 3, 4, 5, 6, 7, 8, 0] }, { moves: [] }).solved).toBe(false);
        expect(slidingPuzzle.check({ size: 3, tiles: [2, 1, 3, 4, 5, 6, 7, 8, 0] }, { moves: [] })).toEqual({ solved: false, errors: [] });
    });

    it('IDA* は最短の手順を出す（8 パズルの最難問は 31 手）', () => {
        const hardest = [8, 6, 7, 2, 5, 4, 3, 0, 1];
        expect(isSolvable(3, hardest)).toBe(true);
        const path = optimalPath(3, hardest, 3000000);
        expect(path).toHaveLength(31);
        expect(isGoal(3, play(3, hardest, path))).toBe(true);
        expect(optimalPath(3, [1, 2, 3, 4, 5, 6, 7, 0, 8], 1000)).toHaveLength(1);
        expect(optimalPath(3, goalTiles(3), 1000)).toEqual([]);
        // 探した数の上限を超えたら null
        expect(optimalPath(3, hardest, 50)).toBeNull();
    });

    it('3×3 は、いつも最短（幅優先で求めた手数と同じ）', () => {
        // ランダムな盤を、空きマスを動かして作る（短い手数の盤は、最短が分かっている）
        const random = createRandom(5);
        for (let i = 0; i < 8; i++) {
            let tiles = goalTiles(3);
            let previous = -1;
            for (let k = 0; k < 6; k++) {
                const blank = tiles.indexOf(0);
                const options = neighbors(3, blank).filter(c => c !== previous);
                const cell = options[Math.floor(random() * options.length)];
                previous = blank;
                tiles = play(3, tiles, [cell]);
            }
            const found = solveTiles(3, tiles);
            expect(found.quality).toBe('optimal');
            expect(found.path.length).toBeLessThanOrEqual(6);
            expect(isGoal(3, play(3, tiles, found.path))).toBe(true);
        }
    });

    it('段階解法は、どの大きさでも、解ける盤を並べ終える', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            for (let seed = 1; seed <= 6; seed++) {
                const { tiles } = generate(seed * 131, difficulty);
                expect(isGoal(size, play(size, tiles, stagedPath(size, tiles)))).toBe(true);
            }
        }
        // 並んでいる盤・1手で並ぶ盤でも投げない
        expect(stagedPath(4, goalTiles(4))).toEqual([]);
        expect(stagedPath(5, [...goalTiles(5).slice(0, 23), 0, 24])).toEqual([24]);
    });

    it('手順の求め方：3×3 は最短、4×4 は最短かそれに近い手順（最短の1.5倍まで）、5×5 は段階解法', () => {
        const q3 = solveTiles(3, generate(3, 'easy').tiles);
        expect(q3.quality).toBe('optimal');
        const q4 = solveTiles(4, generate(3, 'normal').tiles);
        expect(['optimal', 'near']).toContain(q4.quality);
        expect(q4.path.length).toBeLessThan(90);
        expect(solveTiles(5, generate(3, 'hard').tiles).quality).toBe('staged');
        expect(solveTiles(3, [2, 1, 3, 4, 5, 6, 7, 8, 0])).toBeNull();
    });

    it('ヒントを当て続けると並び、手順の途中でも、人が動かした盤からでも続く', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(77, difficulty);
            let state = slidingPuzzle.initialState(puzzle);
            const first = pathFrom(puzzle.size, puzzle.tiles).path.length;
            // 数手でたらめに動かしてから、ヒントで解く
            const random = createRandom(9);
            for (let i = 0; i < 7; i++) state = slidingPuzzle.applyInput(puzzle, state, slidingPuzzle.randomInput(puzzle, state, random));
            let steps = 0;
            while (!slidingPuzzle.check(puzzle, state).solved) {
                const hint = slidingPuzzle.hint(puzzle, state);
                expect(hint.cells).toEqual([hint.input.cell]);
                state = slidingPuzzle.applyInput(puzzle, state, hint.input);
                expect(++steps).toBeLessThan(600);
            }
            expect(slidingPuzzle.hint(puzzle, state)).toBeNull();
            expect(steps).toBeGreaterThan(0);
            expect(first).toBeGreaterThan(0);
        }
    });

    it('ヒントの手数の見立てが、続けたときの手数と合う（3×3 は最短）', () => {
        const puzzle = generate(21, 'easy');
        let state = slidingPuzzle.initialState(puzzle);
        const promised = Number(slidingPuzzle.hint(puzzle, state).message.match(/あと (\d+) 手/)[1]);
        let steps = 0;
        while (!slidingPuzzle.check(puzzle, state).solved) {
            state = slidingPuzzle.applyInput(puzzle, state, slidingPuzzle.hint(puzzle, state).input);
            steps++;
        }
        expect(steps).toBe(promised);
        expect(slidingPuzzle.solve(puzzle).solution.moves).toHaveLength(promised);
    });

    it('解けない問題は solve が 0 を返し、でたらめな入力は空きマスのとなりのタイルを動かす', () => {
        expect(slidingPuzzle.solve({ size: 3, tiles: [2, 1, 3, 4, 5, 6, 7, 8, 0] })).toEqual({ count: 0, solution: null });
        const puzzle = generate(2, 'normal');
        const state = slidingPuzzle.initialState(puzzle);
        const random = createRandom(3);
        for (let i = 0; i < 20; i++) expect(slidingPuzzle.applyInput(puzzle, state, slidingPuzzle.randomInput(puzzle, state, random))).not.toBe(state);
    });

    it('puzzle-kit の記録欄：手数（盤の大きさごと）。保存は sliding-puzzle.bestMoves の { 大きさ: 手数 }', () => {
        const { records } = slidingPuzzle;
        expect(records.storageKey).toBe('bestMoves');
        expect(records.key(generate(1, 'easy'))).toBe('3');
        expect(records.key(generate(1, 'hard'))).toBe('5');
        expect(records.metrics).toEqual([{ id: 'moves', label: '手数' }]);
        expect(records.measure(generate(1, 'easy'), { moves: [1, 2, 3] })).toEqual([3]);
        expect(records.measure(generate(1, 'easy'), null)).toEqual([0]);
    });
});
