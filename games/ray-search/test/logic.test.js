import { describe, it, expect } from 'vitest';
import { endsOf, generate, countSolutions, HIT, BACK, SPECS } from '../public/js/puzzles/ray-search/logic.js';
import type from '../public/js/puzzles/ray-search/index.js';

describe('光線の進み方（5×5）', () => {
    it('吸収・曲がり・反射', () => {
        expect(endsOf(5, [13])[17]).toBe(HIT);      // 左の3番の先に玉
        expect(endsOf(5, [17])[17]).toBe(1);        // ななめ前の玉で曲がって、上の2番へ
        expect(endsOf(5, [5])[15]).toBe(BACK);      // 入り口のすぐ横
    });

    it('出た端から打つと、入った端へ出る', () => {
        const ends = endsOf(8, [10, 29, 44, 51]);
        ends.forEach((end, port) => { if (end >= 0) expect(ends[end]).toBe(port); });
    });
});

describe('問題', () => {
    it.each(Object.keys(SPECS))('%s：全部の結果に合う置き方は1つ', (difficulty) => {
        for (let seed = 1; seed <= 20; seed++) {
            const puzzle = generate(seed, difficulty);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(puzzle.balls).toBe(SPECS[difficulty].balls);
        }
    });

    it('外れた答え合わせは、同じ置き方なら1回だけ数え、記録は光線5本ぶん', () => {
        const puzzle = generate(3, 'easy');
        const answer = type.solve(puzzle).solution.marks;
        let state = type.initialState(puzzle);
        state = type.applyInput(puzzle, state, { type: 'fire', port: 0 });
        const wrong = answer.map((v, i) => (i < 3 ? 1 : 0));
        if (JSON.stringify(wrong) === JSON.stringify(answer)) return;
        state = { ...state, marks: wrong };
        state = type.applyInput(puzzle, state, { type: 'answer' });
        expect(state.done).toBe(false);
        expect(type.applyInput(puzzle, state, { type: 'answer' })).toBe(state);
        state = type.applyInput(puzzle, { ...state, marks: answer }, { type: 'answer' });
        expect(type.check(puzzle, state).solved).toBe(true);
        expect(type.records.measure(puzzle, state)).toEqual([6]);
    });
});
