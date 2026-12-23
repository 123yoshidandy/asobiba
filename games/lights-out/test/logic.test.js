import { describe, it, expect } from 'vitest';
import { generate, lightsOf, neighbors, minSolution, minMoves, isOff, solveLinear, SIZES } from '../public/js/puzzles/lights-out/logic.js';
import lightsOut, { LAST_ROW } from '../public/js/puzzles/lights-out/index.js';

const zeros = (size) => new Array(size * size).fill(0);
const pressed = (size, cells) => { const p = zeros(size); cells.forEach(c => { p[c] = 1; }); return p; };

describe('ライツアウトのロジック', () => {
    it('押すと、そのライトと上下左右が反転する（端は盤の中だけ）', () => {
        expect(neighbors(3, 4).sort()).toEqual([1, 3, 4, 5, 7]);
        expect(neighbors(3, 0).sort()).toEqual([0, 1, 3]);
        expect(neighbors(3, 8).sort()).toEqual([5, 7, 8]);
        const puzzle = { size: 3, lights: zeros(3) };
        expect(lightsOf(puzzle, pressed(3, [4]))).toEqual([0, 1, 0, 1, 1, 1, 0, 1, 0]);
    });

    it('同じマスを2回押すと元に戻り、押す順番は結果に関係しない', () => {
        const puzzle = { size: 4, lights: zeros(4) };
        const state = lightsOut.initialState(puzzle);
        const apply = (cells) => cells.reduce((s, cell) => lightsOut.applyInput(puzzle, s, { cell }), state);
        const twice = apply([5, 5]);
        expect(isOff(lightsOf(puzzle, twice.presses))).toBe(true);
        expect(twice.moves).toBe(2);
        expect(lightsOf(puzzle, apply([1, 6, 11]).presses)).toEqual(lightsOf(puzzle, apply([11, 1, 6]).presses));
    });

    it('3×3 と 6×6 は、どんな盤にも解がちょうど1つ。4×4・5×5 は、解ける盤と解けない盤がある', () => {
        for (const size of [3, 6]) {
            expect(solveLinear(size, zeros(size)).basis).toHaveLength(0);
        }
        expect(solveLinear(4, zeros(4)).basis).toHaveLength(4);
        expect(solveLinear(5, zeros(5)).basis).toHaveLength(2);
        // 4×4 の左上だけ点いた盤は、押しても作れない（逆に押して作った盤だけが出題される）
        expect(solveLinear(4, pressed(4, [0]))).toBeNull();
    });

    it('最少の押し方で、ちょうど全部消える', () => {
        const lights = lightsOf({ size: 5, lights: zeros(5) }, pressed(5, [0, 7, 12, 24]));
        const best = minSolution(5, lights);
        expect(best.weight).toBeLessThanOrEqual(4);
        expect(isOff(lightsOf({ size: 5, lights }, best.presses))).toBe(true);
    });

    it('難しさごとの大きさで問題を作り、最少の解が1つで、手数が増える', () => {
        const least = {};
        for (const [difficulty, size] of Object.entries(SIZES)) {
            const moves = [];
            for (let seed = 1; seed <= 6; seed++) {
                const puzzle = generate(seed * 31, difficulty);
                expect(puzzle.size).toBe(size);
                expect(isOff(puzzle.lights)).toBe(false);
                expect(minSolution(size, puzzle.lights).count).toBe(1);
                moves.push(minMoves(puzzle));
            }
            least[difficulty] = Math.min(...moves);
        }
        expect(least.easy).toBeLessThan(least.normal);
        expect(least.normal).toBeLessThan(least.hard);
    });

    it('ヒントを当て続けると、最少手数ちょうどで解ける', () => {
        const puzzle = generate(77, 'normal');
        let state = lightsOut.initialState(puzzle);
        const total = minMoves(puzzle);
        for (let i = 0; i < total; i++) state = lightsOut.applyInput(puzzle, state, lightsOut.hint(puzzle, state).input);
        expect(lightsOut.check(puzzle, state).solved).toBe(true);
        expect(state.moves).toBe(total);
    });

    it('まちがって押したあとも、ヒントはそこから最少で解く', () => {
        const puzzle = generate(5, 'easy');
        let state = lightsOut.applyInput(puzzle, lightsOut.initialState(puzzle), { cell: 0 });
        const total = minSolution(puzzle.size, lightsOf(puzzle, state.presses)).weight;
        const start = state.moves;
        while (!lightsOut.check(puzzle, state).solved) state = lightsOut.applyInput(puzzle, state, lightsOut.hint(puzzle, state).input);
        expect(state.moves - start).toBe(total);
    });
});

describe('遊び方の 5×5 の表', () => {
    const toBits = (text) => [...text].map(c => (c === '●' ? 1 : 0));
    // 上の段から順に、点いているライトの真下を押す
    const chase = (lights) => {
        const puzzle = { size: 5, lights };
        const presses = zeros(5);
        for (let cell = 5; cell < 25; cell++) if (lightsOf(puzzle, presses)[cell - 5]) presses[cell] = 1;
        return lightsOf(puzzle, presses);
    };

    it('残り方ごとのとおりに最上段を押して、もう一度下ろすと全部消える', () => {
        for (const [left, top] of LAST_ROW) {
            const lights = [...zeros(5).slice(0, 20), ...toBits(left)];
            const next = lightsOf({ size: 5, lights }, [...toBits(top), ...zeros(5).slice(0, 20)]);
            expect(isOff(chase(next)), left).toBe(true);
        }
    });
});

describe('追加の記録欄', () => {
    it('手数と、最少より多い手数を出す', () => {
        const puzzle = generate(77, 'easy');
        const { solution } = lightsOut.solve(puzzle);
        expect(lightsOut.records.measure(puzzle, solution)).toEqual([solution.moves, 0]);
        expect(lightsOut.records.measure(puzzle, { ...solution, moves: solution.moves + 2 })).toEqual([solution.moves + 2, 2]);
        expect(lightsOut.records.key(puzzle)).toBe('4');
    });
});

describe('ヒントの理由', () => {
    it('2段目より下をすすめるときは、真上のライトが点いている', () => {
        const puzzle = generate(77, 'hard');
        let state = lightsOut.initialState(puzzle);
        while (!lightsOut.check(puzzle, state).solved) {
            const { input, message } = lightsOut.hint(puzzle, state);
            if (input.cell >= puzzle.size) {
                expect(lightsOf(puzzle, state.presses)[input.cell - puzzle.size]).toBe(1);
                expect(message).toContain('真上のライト');
            } else expect(message).toContain('最上段');
            state = lightsOut.applyInput(puzzle, state, input);
        }
    });
});
