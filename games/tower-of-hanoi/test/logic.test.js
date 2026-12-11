import { describe, it, expect } from 'vitest';
import towerOfHanoi from '../public/js/puzzles/tower-of-hanoi/index.js';
import {
    PLAN, generate, validPuzzle, startStacks, stacksAfter, canMove, legalMoves, moveStacks,
    optimalMoves, movesLeft, nextMove, solutionFrom, isGoal, starsFor, pegName
} from '../public/js/puzzles/tower-of-hanoi/logic.js';

// Frame-Stewart の式（4本杭の最少手数）：円盤 n 枚の最少手数 = min over k of 2 * F(k) + 2^(n-k) - 1
const frameStewart = (n) => {
    const best = [0];
    for (let m = 1; m <= n; m++) {
        let min = Infinity;
        for (let k = 0; k < m; k++) min = Math.min(min, 2 * best[k] + 2 ** (m - k) - 1);
        best[m] = min;
    }
    return best[n];
};

const play = (puzzle, moves) => ({ moves });

describe('ハノイの塔のロジック', () => {
    it('難しさごとの問題：やさしい 3本・3〜5枚、ふつう 3本・6〜10枚、むずかしい 4本・5〜10枚。シードで枚数が決まる', () => {
        for (const [difficulty, { pegs, min, max }] of Object.entries(PLAN)) {
            const seen = new Set();
            for (let seed = 0; seed < 40; seed++) {
                const puzzle = generate(seed * 17 + 3, difficulty);
                expect(validPuzzle(puzzle)).toBe(true);
                expect(puzzle.pegs).toBe(pegs);
                expect(puzzle.discs).toBeGreaterThanOrEqual(min);
                expect(puzzle.discs).toBeLessThanOrEqual(max);
                seen.add(puzzle.discs);
            }
            expect(seen.size).toBe(max - min + 1);
        }
    });

    it('最少手数：3本杭は 2^n - 1、4本杭は Frame-Stewart の式と同じ（n = 1〜10）', () => {
        for (let discs = 1; discs <= 10; discs++) {
            expect(optimalMoves({ pegs: 3, discs })).toBe(2 ** discs - 1);
            expect(optimalMoves({ pegs: 4, discs })).toBe(frameStewart(discs));
        }
        expect(optimalMoves({ pegs: 4, discs: 4 })).toBe(9);
    });

    it('大きい円盤は、小さい円盤の上に置けない。空の杭・大きい円盤の上には置ける', () => {
        let stacks = startStacks({ pegs: 3, discs: 3 });
        expect(canMove(stacks, 0, 0)).toBe(false);
        expect(canMove(stacks, 1, 2)).toBe(false); // 空の杭から
        expect(canMove(stacks, 0, 1)).toBe(true);
        stacks = moveStacks(stacks, 0, 1); // 円盤 1 が中の杭へ
        expect(canMove(stacks, 0, 1)).toBe(false); // 円盤 2 は、円盤 1 の上に置けない
        expect(canMove(stacks, 0, 2)).toBe(true);
        expect(canMove(stacks, 1, 0)).toBe(true); // 円盤 1 は、円盤 2 の上に戻せる
        expect(legalMoves(stacks)).toHaveLength(3);
        expect(stacks.flat()).toHaveLength(3);
        expect(stacksAfter({ pegs: 3, discs: 3 }, [[0, 1], [0, 1]])).toBeNull(); // 反則の手を含む
        expect(stacksAfter({ pegs: 3, discs: 3 }, [[0, 5]])).toBeNull();
    });

    it('3枚の最少の7手で、右の杭に移ってクリアになる（6手ではまだ、8手目は打てない）', () => {
        const puzzle = { pegs: 3, discs: 3 };
        const seven = [[0, 2], [0, 1], [2, 1], [0, 2], [1, 0], [1, 2], [0, 2]];
        expect(towerOfHanoi.check(puzzle, play(puzzle, seven.slice(0, 6))).solved).toBe(false);
        expect(towerOfHanoi.check(puzzle, play(puzzle, seven)).solved).toBe(true);
        expect(isGoal(puzzle, stacksAfter(puzzle, seven))).toBe(true);
        expect(solutionFrom(puzzle, startStacks(puzzle))).toEqual(seven);
        const done = play(puzzle, seven);
        expect(towerOfHanoi.applyInput(puzzle, done, { from: 2, to: 0 })).not.toBe(done); // 戻すのは打てる（クリア後は画面が止める）
        expect(towerOfHanoi.applyInput(puzzle, play(puzzle, []), { from: 0, to: 0 }).moves).toEqual([]);
    });

    it('ヒントを当て続けると、最少手数ちょうどで移せる（3本・4本、はじめから）', () => {
        for (const puzzle of [{ pegs: 3, discs: 6 }, { pegs: 4, discs: 7 }, { pegs: 4, discs: 10 }]) {
            let state = towerOfHanoi.initialState(puzzle);
            while (!towerOfHanoi.check(puzzle, state).solved) state = towerOfHanoi.applyInput(puzzle, state, towerOfHanoi.hint(puzzle, state).input);
            expect(state.moves).toHaveLength(optimalMoves(puzzle));
        }
    });

    it('まちがえて遠回りした盤からも、ヒントは「その盤からの最少」を示し、1手ごとに残りが1つ減る', () => {
        const puzzle = { pegs: 3, discs: 5 };
        let state = { moves: [[0, 1], [0, 2], [1, 2], [0, 1], [2, 0]] }; // 最少の道から外れた盤
        let left = movesLeft(puzzle, stacksAfter(puzzle, state.moves));
        expect(left).toBeGreaterThan(0);
        while (left > 0) {
            const hint = towerOfHanoi.hint(puzzle, state);
            expect(hint.message).toContain(`あと ${left} 手`);
            state = towerOfHanoi.applyInput(puzzle, state, hint.input);
            left--;
            expect(movesLeft(puzzle, stacksAfter(puzzle, state.moves))).toBe(left);
        }
        expect(towerOfHanoi.hint(puzzle, state)).toBeNull();
        expect(nextMove(puzzle, stacksAfter(puzzle, state.moves))).toBeNull();
    });

    it('★：最少なら3、最少の1.5倍までなら2、それより多いと1', () => {
        expect(starsFor(7, 7)).toBe(3);
        expect(starsFor(7, 8)).toBe(2);
        expect(starsFor(7, 11)).toBe(2);
        expect(starsFor(7, 12)).toBe(1);
        expect(starsFor(1023, 1534)).toBe(2);
    });

    it('杭の呼び名と、手数の自己ベストの鍵・ステージ（円盤の数ごと）', () => {
        expect([0, 1, 2].map(peg => pegName({ pegs: 3 }, peg))).toEqual(['左', '中', '右']);
        expect([0, 3].map(peg => pegName({ pegs: 4 }, peg))).toEqual(['左', '右']);
        expect(towerOfHanoi.records.key({ pegs: 4, discs: 7 })).toBe('4:7');
        expect(towerOfHanoi.records.measure({ pegs: 3, discs: 3 }, { moves: [[0, 2], [0, 1]] })).toEqual([2]);
        // ステージの面は、どの難しさでも、小さい枚数から順に1枚ずつ増える（3〜10枚が、3本杭だけで全部そろう）
        const discsOf = (difficulty) => towerOfHanoi.stages.filter(s => s.difficulty === difficulty).map(s => generate(s.seed, difficulty).discs);
        expect(discsOf('easy')).toEqual([3, 4, 5]);
        expect(discsOf('normal')).toEqual([6, 7, 8, 9, 10]);
        expect(discsOf('hard')).toEqual([5, 6, 7, 8, 9, 10]);
        expect(towerOfHanoi.stages.map(s => s.label)).toContain('10枚');
    });
});
