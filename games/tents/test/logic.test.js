import { unpaired } from '../public/js/puzzles/tents/logic.js';
import { describe, it, expect } from 'vitest';
import { generate, countSolutions, canPair, shapeOf, solvesByLogic, SIZES, TENT } from '../public/js/puzzles/tents/logic.js';
import tents from '../public/js/puzzles/tents/index.js';

describe('テントのロジック', () => {
    it('テントを置けるのは、木ではなく、となりに木があるマスだけ', () => {
        // 木は真ん中（3×3）
        const { candidate } = shapeOf({ width: 3, height: 3, trees: [4], rows: [1, 0, 0], cols: [0, 1, 0] });
        expect(candidate.map(Number)).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0]);
    });

    it('木とテントを1つずつ組にできるか', () => {
        const puzzle = { width: 3, height: 1, trees: [0, 2], rows: [1], cols: [0, 1, 0] };
        // テント1つに木2本は組にできない
        expect(canPair(puzzle, cell => cell === 1)).toBe(false);
        const two = { width: 2, height: 2, trees: [0, 3], rows: [1, 1], cols: [1, 1] };
        expect(canPair(two, cell => cell === 1 || cell === 2)).toBe(true);
    });

    it('答えを数える：行と列の数で、置き方が決まる', () => {
        // T . / . . ：右に置くか下に置くか。列の数で右に決まる
        expect(countSolutions({ width: 2, height: 2, trees: [0], rows: [1, 0], cols: [0, 1] }).count).toBe(1);
        // 行と列の数が合わなければ解なし
        expect(countSolutions({ width: 2, height: 2, trees: [0], rows: [0, 0], cols: [0, 1] }).count).toBe(0);
    });

    it('難しさごとの大きさで問題を作り、答えは1つ。やさしいは理屈だけで解ける', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            const puzzle = generate(5, difficulty);
            expect(puzzle.width).toBe(size);
            expect(puzzle.height).toBe(size);
            expect(puzzle.rows.reduce((a, b) => a + b, 0)).toBe(puzzle.trees.length);
            expect(countSolutions(puzzle).count).toBe(1);
        }
        expect(solvesByLogic(generate(5, 'easy'), 'basic')).toBe(true);
    });

    it('テントを置くと解け、となり合うテントはまちがい', () => {
        const puzzle = { width: 2, height: 2, trees: [0], rows: [1, 0], cols: [0, 1] };
        const solved = tents.applyInput(puzzle, tents.initialState(puzzle), { cells: [1], value: TENT });
        expect(tents.check(puzzle, solved).solved).toBe(true);
        const pair = { width: 3, height: 2, trees: [0, 2], rows: [0, 2], cols: [1, 0, 1] };
        const touching = tents.applyInput(pair, tents.initialState(pair), { cells: [3, 4], value: TENT });
        expect(tents.check(pair, touching).solved).toBe(false);
    });

    it('ヒント：最後まで、答えを見せずに理由を付けて正しい手で進む', () => {
        for (const seed of [1, 2, 3]) {
            const puzzle = generate(seed, 'hard');
            const { solution } = tents.solve(puzzle);
            let state = tents.initialState(puzzle);
            for (let i = 0; i < 300 && !tents.check(puzzle, state).solved; i++) {
                const { input, message } = tents.hint(puzzle, state);
                expect(message).not.toBe('ここにテントが入ります');
                for (const cell of input.cells) expect(input.value === TENT).toBe(solution.cells[cell] === TENT);
                state = tents.applyInput(puzzle, state, input);
            }
            expect(tents.check(puzzle, state).solved).toBe(true);
        }
    });
});

describe('組にできない所', () => {
    // 3×3。木は 0 と 2、テントは 1（両方の木のとなり）と 7（となりに木がない）
    const puzzle = { width: 3, height: 3, trees: [0, 2], rows: [1, 0, 1], cols: [0, 2, 0] };
    const on = (...cells) => (cell) => cells.includes(cell);

    it('となりに木がないテントと、となりにテントがない木を返す', () => {
        expect(unpaired(puzzle, on(1, 7))).toEqual({ trees: [], tents: [7] });
        expect(unpaired(puzzle, on(3, 7))).toEqual({ trees: [2], tents: [7] });
    });

    it('1つのテントを取り合う木は、両方とそのテントを返す', () => {
        const shared = { width: 3, height: 3, trees: [0, 2, 8], rows: [1, 0, 0], cols: [0, 1, 0] };
        const found = unpaired(shared, on(1, 7));
        expect(found.trees.sort()).toEqual([0, 2]);
        expect(found.tents).toEqual([1]);
    });

    it('組にできれば空', () => {
        expect(unpaired(puzzle, on(1, 5))).toEqual({ trees: [], tents: [] });
    });
});
