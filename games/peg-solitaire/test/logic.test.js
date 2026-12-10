import { describe, it, expect } from 'vitest';
import { boardInfo, canJump, overOf, pegsOf, pegsAfter, countPegs, legalMoves, solveFrom, generate, fullBoard, holeOf, PLAN } from '../public/js/puzzles/peg-solitaire/logic.js';
import pegSolitaire from '../public/js/puzzles/peg-solitaire/index.js';

const CENTER = 24;
const english = (pegs) => ({ board: 'english', pegs });

describe('ペグソリティアのロジック', () => {
    it('盤は、英国式が33穴（飛ぶ手の並びが76通り）、フランス式が37穴（92通り）', () => {
        const en = boardInfo('english');
        const fr = boardInfo('french');
        expect([en.size, en.moves.length]).toEqual([33, 76]);
        expect([fr.size, fr.moves.length]).toEqual([37, 92]);
        expect(en.has(0)).toBe(false); // 英国式の角は穴ではない
        expect(fr.has(1)).toBe(false);
        expect(fr.has(8)).toBe(true); // フランス式は角が丸い（(1,1) は穴）
        expect(en.has(8)).toBe(false);
    });

    it('縦か横に、駒を1つ飛び越して、空き穴に入る。斜め・2つ離れていない・空き穴でない先には飛べない', () => {
        const pegs = pegsOf(english([22, 23, 16, 17]));
        expect(overOf(22, 24)).toBe(23);
        expect(overOf(10, 24)).toBe(17);
        expect(overOf(16, 24)).toBe(-1); // 斜め
        expect(overOf(22, 23)).toBe(-1);
        expect(canJump('english', pegs, 22, 24)).toBe(true);
        expect(canJump('english', pegs, 24, 22)).toBe(false); // 24 に駒がない
        expect(canJump('english', pegs, 22, 16)).toBe(false); // 先が空いていても、間の駒がない（斜め）
        expect(canJump('english', pegs, 16, 18)).toBe(true); // 16 → 17 を飛び越して 18
        expect(canJump('english', pegsOf(english([22, 23, 24])), 22, 24)).toBe(false); // 先が埋まっている
    });

    it('飛んだ駒は先に移り、飛び越された駒は取り除かれ、手の記録から同じ盤になる。反則の手を含む記録は盤にならない', () => {
        const puzzle = english([22, 23, 16, 30]);
        let state = pegSolitaire.initialState(puzzle);
        const same = pegSolitaire.applyInput(puzzle, state, { from: 16, to: 18 });
        expect(same).toBe(state); // 16 の先に飛び越す駒がない
        state = pegSolitaire.applyInput(puzzle, state, { from: 22, to: 24 });
        expect(state.moves).toEqual([[22, 24]]);
        expect([...pegsAfter(puzzle, state.moves).keys()].filter(i => pegsAfter(puzzle, state.moves)[i])).toEqual([16, 24, 30]);
        expect(pegsAfter(puzzle, [[22, 24], [22, 24]])).toBeNull();
        expect(pegSolitaire.check(puzzle, { moves: [[1, 2]] })).toEqual({ solved: false, errors: [] });
    });

    it('駒が1個になればクリア。2個以上で動けなければ失敗（クリアではない）', () => {
        const puzzle = english([22, 23, 10]);
        const stuck = { moves: [[22, 24]] };
        expect(countPegs(pegsAfter(puzzle, stuck.moves))).toBe(2);
        expect(legalMoves('english', pegsAfter(puzzle, stuck.moves))).toEqual([]);
        expect(pegSolitaire.check(puzzle, stuck).solved).toBe(false);
        expect(pegSolitaire.check(english([22, 23]), { moves: [[22, 24]] }).solved).toBe(true);
    });

    it('1手戻す入力で、直前の手が取り消される（手がなければ何も変わらない）', () => {
        const puzzle = english([22, 23, 16, 30]);
        const start = pegSolitaire.initialState(puzzle);
        expect(pegSolitaire.applyInput(puzzle, start, { back: true })).toBe(start);
        const moved = pegSolitaire.applyInput(puzzle, start, { from: 22, to: 24 });
        expect(pegSolitaire.applyInput(puzzle, moved, { back: true })).toEqual(start);
    });

    it('難しさごとの問題：やさしいは英国式の8個、ふつうは英国式の32個、むずかしいはフランス式の36個。どれも1個にできる', () => {
        const easy = generate(7, 'easy');
        expect([easy.board, easy.pegs.length]).toEqual(['english', 8]);
        for (let seed = 1; seed <= 6; seed++) {
            const puzzle = generate(seed * 13, 'easy');
            expect(pegSolitaire.solve(puzzle).count).toBe(1);
            expect(legalMoves('english', pegsOf(puzzle)).length).toBeGreaterThan(0);
        }
        for (const [difficulty, board, pegs] of [['normal', 'english', 32], ['hard', 'french', 36]]) {
            const puzzle = generate(3, difficulty);
            expect([puzzle.board, puzzle.pegs.length]).toEqual([board, pegs]);
            expect(PLAN[difficulty].holes).toContain(holeOf(puzzle));
        }
    });

    it('盤いっぱいの問題の空き穴は、どれも1個にできる（ふつうの中央が定番）', () => {
        expect(PLAN.normal.holes.filter(h => h === CENTER).length).toBeGreaterThan(PLAN.normal.holes.length / 3);
        for (const [board, holes] of [['english', PLAN.normal.holes], ['french', PLAN.hard.holes]]) {
            for (const hole of new Set(holes)) {
                const result = solveFrom(board, pegsOf(fullBoard(board, hole)));
                expect(result.status, `${board} の ${hole}`).toBe('solved');
                expect(result.path).toHaveLength(boardInfo(board).size - 2);
            }
        }
    });

    it('ヒントを当て続けると、手の数ちょうど（駒の数 - 1）で1個になる', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(11, difficulty);
            let state = pegSolitaire.initialState(puzzle);
            while (!pegSolitaire.check(puzzle, state).solved) state = pegSolitaire.applyInput(puzzle, state, pegSolitaire.hint(puzzle, state).input);
            expect(state.moves).toHaveLength(puzzle.pegs.length - 1);
        }
    });

    it('行き止まりの盤では、ヒントが1手戻すよう伝え、戻すと1個にできる盤に戻る', () => {
        let found = 0;
        for (let seed = 1; seed <= 40 && found < 3; seed++) {
            const puzzle = generate(seed, 'easy');
            const start = pegSolitaire.initialState(puzzle);
            for (const { from, to } of legalMoves('easy' && 'english', pegsOf(puzzle))) {
                const state = pegSolitaire.applyInput(puzzle, start, { from, to });
                if (solveFrom('english', pegsAfter(puzzle, state.moves)).status !== 'dead') continue;
                found++;
                const hint = pegSolitaire.hint(puzzle, state);
                expect(hint.input).toEqual({ back: true });
                expect(hint.message).toContain('待った');
                expect(pegSolitaire.applyInput(puzzle, state, hint.input)).toEqual(start);
            }
        }
        expect(found).toBeGreaterThan(0);
    });

    it('調べる数の上限に届くと「分からない」を返し、嘘の「1個にできない」は言わない', () => {
        // フランス式の中央の穴は、1個にできない（調べ尽くすには時間がかかるので、上限を小さくして確かめる）
        const result = solveFrom('french', pegsOf(fullBoard('french', CENTER)), { budget: 2000 });
        expect(result.status).toBe('unknown');
        expect(solveFrom('english', pegsOf(english([22, 23])), { budget: 1 }).status).toBe('solved');
    });
});
