import { describe, it, expect } from 'vitest';
import { generate, search, parse, moves, trace } from '../public/js/puzzles/paper-golf/logic.js';
import type from '../public/js/puzzles/paper-golf/index.js';

const puzzle = { width: 4, height: 3, balls: [{ cell: 0, strokes: 3 }], holes: [11], water: [] };

describe('ヘルゴルフの決まり', () => {
    it('打つたびに1マスずつ短くなり、穴で止まると解ける', () => {
        const state = type.applyInput(puzzle, type.initialState(puzzle), { type: 'go', ball: 0, cell: 3 });
        expect(state.paths).toEqual([[3]]);
        const next = type.applyInput(puzzle, state, { type: 'go', ball: 0, cell: 11 });
        expect(type.check(puzzle, next).solved).toBe(true);
    });

    it('池には止まれず、飛び越せる', () => {
        const wet = { ...puzzle, water: [3] };
        expect(moves(parse(wet), 0, [], new Array(12).fill(false))).toEqual([]);
        expect(moves(parse({ ...puzzle, water: [1] }), 0, [], new Array(12).fill(false))).toContain(3);
    });

    it('決まりに合わない状態は認めない', () => {
        expect(trace(parse(puzzle), { paths: [[5]] })).toBe(null);
        expect(type.check(puzzle, { paths: [[5]] })).toEqual({ solved: false, errors: [] });
    });

    it('作った問題の答えは1つ', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) expect(search(generate(3, difficulty)).count).toBe(1);
    });
});
