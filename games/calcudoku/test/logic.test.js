import { describe, it, expect } from 'vitest';
import { generate, countSolutions, evaluate, cageLabel, domains, nextDeduction, SPECS, errorReason, restText } from '../public/js/puzzles/calcudoku/logic.js';
import calcudoku from '../public/js/puzzles/calcudoku/index.js';

const unique = (puzzle) => countSolutions(puzzle, 2).count === 1;

describe('枠の計算', () => {
    it('足し算・掛け算・引き算・割り算・1マスの目標を出す', () => {
        expect(evaluate('+', [1, 2, 3])).toBe(6);
        expect(evaluate('×', [2, 3, 4])).toBe(24);
        expect(evaluate('−', [5, 2])).toBe(3);
        expect(evaluate('−', [2, 5])).toBe(3);
        expect(evaluate('÷', [6, 3])).toBe(2);
        expect(evaluate('÷', [3, 6])).toBe(2);
        expect(evaluate('÷', [5, 3])).toBe(null);
        expect(evaluate('=', [4])).toBe(4);
        expect(evaluate('−', [1, 2, 3])).toBe(null);
    });

    it('盤に書く文字：1マスは数字だけ、ほかは目標と記号', () => {
        expect(cageLabel({ op: '=', target: 3, cells: [0] })).toBe('3');
        expect(cageLabel({ op: '×', target: 12, cells: [0, 1] })).toBe('12×');
    });
});

describe('問題の作り方', () => {
    it.each(['easy', 'normal', 'hard'])('%s：全マスがちょうど1つの枠に入り（つながっている）、演算が合い、解は1つ', (difficulty) => {
        const spec = SPECS[difficulty];
        for (const seed of [1, 2, 3, 4]) {
            const puzzle = generate(seed, difficulty);
            expect(puzzle.size).toBe(spec.size);
            const { grid } = countSolutions(puzzle, 1);
            const seen = new Set();
            for (const cage of puzzle.cages) {
                expect(evaluate(cage.op, cage.cells.map(c => grid[c]))).toBe(cage.target);
                if (cage.op === '−' || cage.op === '÷') expect(cage.cells.length).toBe(2);
                if (cage.cells.length === 1) expect(cage.op).toBe('=');
                cage.cells.forEach(c => { expect(seen.has(c)).toBe(false); seen.add(c); });
            }
            expect(seen.size).toBe(spec.size * spec.size);
            expect(unique(puzzle)).toBe(true);
        }
    });

    it('答えは、どの行・列にも 1〜N が1つずつ', () => {
        const puzzle = generate(9, 'hard');
        const { grid } = countSolutions(puzzle, 1);
        const { size } = puzzle;
        for (let k = 0; k < size; k++) {
            const row = new Set(Array.from({ length: size }, (_, j) => grid[k * size + j]));
            const col = new Set(Array.from({ length: size }, (_, j) => grid[j * size + k]));
            expect(row.size).toBe(size);
            expect(col.size).toBe(size);
        }
    });

    it('やさしいは足し算と引き算と1マスだけ。ふつう・むずかしいは掛け算と割り算も出る', () => {
        const ops = (difficulty) => new Set([1, 2, 3, 4, 5, 6, 7, 8].flatMap(seed => generate(seed, difficulty).cages.map(c => c.op)));
        expect([...ops('easy')].every(op => ['=', '+', '−'].includes(op))).toBe(true);
        for (const difficulty of ['normal', 'hard']) {
            const set = ops(difficulty);
            expect(set.has('×') && set.has('÷')).toBe(true);
        }
    });

    it('目標を1つ変えた問題は、答えが変わるか解がなくなる', () => {
        const puzzle = generate(7, 'normal');
        const broken = { ...puzzle, cages: puzzle.cages.map((c, i) => (i === 0 ? { ...c, target: c.target + 1 } : c)) };
        const { grid } = countSolutions(puzzle, 1);
        const result = countSolutions(broken, 1);
        expect(result.count === 0 || result.grid.some((d, i) => d !== grid[i])).toBe(true);
    });
});

describe('判定とヒント', () => {
    it('同じ行の重なりと、計算が合わなくなった枠を、まちがいとして示す', () => {
        const puzzle = { size: 3, cages: [{ cells: [0, 1], op: '+', target: 3 }, { cells: [2], op: '=', target: 3 }, { cells: [3, 4, 5, 6, 7, 8], op: '+', target: 15 }] };
        const state = (values) => ({ values, notes: new Array(9).fill(0) });
        expect(calcudoku.check(puzzle, state([2, 2, 0, 0, 0, 0, 0, 0, 0])).errors).toEqual([0, 1]);
        expect(calcudoku.check(puzzle, state([1, 3, 0, 0, 0, 0, 0, 0, 0])).errors).toEqual([0, 1]);
        expect(calcudoku.check(puzzle, state([1, 2, 3, 0, 0, 0, 0, 0, 0])).errors).toEqual([]);
        expect(calcudoku.check(puzzle, state(new Array(9).fill(0))).solved).toBe(false);
    });

    it('1マスの枠は、候補が1つに決まる', () => {
        const puzzle = generate(3, 'easy');
        const single = puzzle.cages.find(c => c.cells.length === 1);
        const dom = domains(puzzle, new Array(16).fill(0));
        expect(dom[single.cells[0]]).toBe(1 << single.target);
    });

    it('理屈で決まる手は、答えと同じ数字を理由つきで示す', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(5, difficulty);
            const { grid } = countSolutions(puzzle, 1);
            const found = nextDeduction(puzzle, new Array(puzzle.size * puzzle.size).fill(0));
            expect(found).not.toBeNull();
            expect(found.value).toBe(grid[found.cell]);
            expect(found.message).toContain('です');
        }
    });

    it('まちがった数字は、ヒントでまず消す', () => {
        const puzzle = generate(2, 'normal');
        const { grid } = countSolutions(puzzle, 1);
        const state = calcudoku.initialState(puzzle);
        const wrongValue = (grid[0] % puzzle.size) + 1;
        const next = calcudoku.applyInput(puzzle, state, { type: 'set', cell: 0, value: wrongValue });
        const hint = calcudoku.hint(puzzle, next);
        expect(hint.input).toEqual({ type: 'set', cell: 0, value: 0 });
    });

    it('メモは、数字を入れると同じ行・列から消える', () => {
        const puzzle = generate(2, 'easy');
        let state = calcudoku.initialState(puzzle);
        state = calcudoku.applyInput(puzzle, state, { type: 'note', cell: 1, value: 3 });
        state = calcudoku.applyInput(puzzle, state, { type: 'note', cell: 4, value: 3 });
        expect(state.notes[1]).toBe(1 << 3);
        state = calcudoku.applyInput(puzzle, state, { type: 'set', cell: 0, value: 3 });
        expect(state.notes[1]).toBe(0);
        expect(state.notes[4]).toBe(0);
    });
});

describe('赤くなった理由', () => {
    const puzzle = { size: 4, cages: [{ op: '×', target: 12, cells: [0, 1] }, { op: '=', target: 2, cells: [2] }] };
    const gridOf = (pairs) => { const grid = new Array(16).fill(0); for (const [i, d] of pairs) grid[i] = d; return grid; };

    it('行の重なりと、枠の計算の理由を出す', () => {
        expect(errorReason(puzzle, gridOf([]))).toBe('');
        expect(errorReason(puzzle, gridOf([[4, 1], [6, 1]]))).toBe('同じ行に 1 が2つあります');
        expect(errorReason(puzzle, gridOf([[0, 1]]))).toBe('「12×」の枠は、この数字があると作れません');
        expect(errorReason(puzzle, gridOf([[0, 3], [1, 2]]))).toBe('「12×」の枠の計算が合いません');
        expect(errorReason(puzzle, gridOf([[2, 1]]))).toBe('1マスの枠には 2 が入ります');
    });

    it('合計を超えるときは、のこりをマイナスで出さない', () => {
        expect(restText(7, 8, 1)).toBe('いま 8 で、7 を超えています');
        expect(restText(7, 7, 1)).toBe('いま 7、のこり 1 マスに入れると 7 を超えます');
        expect(restText(7, 4, 1)).toBe('いま 4、のこり 1 マスで 3 です');
    });
});
