import { describe, it, expect } from 'vitest';
import triathlon from '../public/js/puzzles/triathlon/index.js';
import { EVENTS, EVENT_IDS, getEvent } from '../public/js/puzzles/events.js';
import { planSet, buildPuzzle } from '../public/js/puzzle-set.js';
import { EVENT_IDS as SYNCED_IDS } from '../scripts/events.mjs';

describe('パズルトライアスロンの種類', () => {
    it('種目の一覧が、同期の対象の一覧と同じで、どの種目も遊び方の例を持つ', () => {
        expect(EVENT_IDS).toEqual(SYNCED_IDS);
        for (const event of EVENTS) expect(event.examples?.length).toBeGreaterThan(0);
        expect(triathlon.examples).toHaveLength(EVENTS.length);
    });

    it('問題は { event, puzzle }。同じシードなら同じ種目・同じ問題で、シードを変えるといろいろな種目が出る', () => {
        const seen = new Set();
        for (let seed = 1; seed <= 40; seed++) {
            const puzzle = triathlon.generate(seed, 'easy');
            expect(EVENT_IDS).toContain(puzzle.event);
            expect(triathlon.generate(seed, 'easy')).toEqual(puzzle);
            seen.add(puzzle.event);
        }
        expect(seen.size).toBeGreaterThanOrEqual(EVENT_IDS.length - 1);
    });

    it('どの種目も、包んだ種類から最後まで解ける（ヒントの手を当て続ける）', () => {
        for (const event of EVENT_IDS) {
            let seed = 1;
            let puzzle = triathlon.generate(seed, 'easy');
            while (puzzle.event !== event) puzzle = triathlon.generate(++seed, 'easy');
            let state = triathlon.initialState(puzzle);
            for (let i = 0; i < 3000 && !triathlon.check(puzzle, state).solved; i++) {
                state = triathlon.applyInput(puzzle, state, triathlon.hint(puzzle, state).input);
            }
            expect(triathlon.check(puzzle, state).solved, event).toBe(true);
            expect(triathlon.hint(puzzle, state)).toBeNull();
        }
    });

    it('知らない種目・壊れた問題は、投げずに解けていない扱いにする', () => {
        for (const puzzle of [null, {}, { event: 'x', puzzle: {} }, { event: 'sudoku' }]) {
            expect(triathlon.check(puzzle, {})).toEqual({ solved: false, errors: [] });
            expect(triathlon.hint(puzzle, {})).toBeNull();
            expect(triathlon.solve(puzzle).count).toBe(0);
            expect(triathlon.applyInput(puzzle, 'state', {})).toBe('state');
        }
    });

    it('組（puzzle-kit の planSet）は、種目つきの問題になり、答えとシードを含まない', () => {
        const entries = planSet({ seed: 7, difficulty: 'normal', count: 5 }).map(buildPuzzle);
        expect(entries).toHaveLength(5);
        for (const entry of entries) {
            expect(entry.type).toBe('triathlon');
            expect(getEvent(entry.puzzle.event)).not.toBeNull();
            expect(Object.keys(entry)).toEqual(['type', 'difficulty', 'puzzle']);
            expect(JSON.stringify(entry)).not.toMatch(/seed|solution/i);
        }
    });

    it('遊び方：種目ごとに1段落があり、例の図は、その種目の段落のあとに置く', () => {
        expect(triathlon.rules).toHaveLength(2 + EVENTS.length);
        triathlon.examples.forEach((example, i) => {
            expect(example.rule).toBe(2 + i);
            expect(triathlon.rules[example.rule]).toContain(EVENTS[i].name);
            expect(example.puzzle.event).toBe(EVENTS[i].id);
        });
    });
});
