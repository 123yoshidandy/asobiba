import { describe, expect, it } from 'vitest';
import { recordsProblem, normalizeRecords, serializeRecords, updateRecord, measureOf, recordSolved, metricNote, recordList } from '../client/js/records.js';

const TWO = {
    storageKey: 'best',
    key: (puzzle) => puzzle.rows.join('/'),
    metrics: [{ id: 'steps', label: '手数' }, { id: 'pushes', label: '押した' }],
    measure: (puzzle, state) => [state.steps, state.pushes]
};
const ONE = { storageKey: 'bestMoves', key: (puzzle) => puzzle.size, metrics: [{ id: 'moves', label: '手数' }], measure: (puzzle, state) => [state.moves.length] };

describe('追加の記録欄（records）', () => {
    it('決まりに合わなければ理由を返す。なければ問題なし', () => {
        expect(recordsProblem(undefined)).toBeNull();
        expect(recordsProblem(TWO)).toBeNull();
        expect(recordsProblem({ ...TWO, storageKey: '' })).toMatch(/storageKey/);
        expect(recordsProblem({ ...TWO, metrics: [] })).toMatch(/metrics/);
        expect(recordsProblem({ ...TWO, metrics: [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }] })).toMatch(/重なって/);
        expect(recordsProblem({ ...TWO, measure: null })).toMatch(/measure/);
    });

    it('昔の保存の形（[手数, 押した数]・手数だけの数）をそのまま読み、同じ形で書き戻す', () => {
        expect(normalizeRecords({ a: [10, 4], b: 'x', c: [1], d: [1.5, 2] }, 2)).toEqual({ a: [10, 4] });
        expect(normalizeRecords({ 3: 22, 4: -1 }, 1)).toEqual({ 3: [22] });
        expect(normalizeRecords(null, 1)).toEqual({});
        expect(normalizeRecords([1, 2], 1)).toEqual({});
        expect(serializeRecords({ a: [10, 4] }, 2)).toEqual({ a: [10, 4] });
        expect(serializeRecords({ 3: [22] }, 1)).toEqual({ 3: 22 });
    });

    it('最少だけを残し、更新したか・初めてかを返す', () => {
        const all = {};
        expect(updateRecord(all, 'k', [10, 5])).toEqual({ best: [10, 5], first: true, improved: [false, false] });
        expect(updateRecord(all, 'k', [12, 4])).toEqual({ best: [10, 4], first: false, improved: [false, true] });
        expect(updateRecord(all, 'k', [9, 4])).toEqual({ best: [9, 4], first: false, improved: [true, false] });
    });

    it('measure が決まりに合わなければ null', () => {
        expect(measureOf(TWO, {}, { steps: 3, pushes: 1 })).toEqual([3, 1]);
        expect(measureOf(TWO, {}, { steps: -1, pushes: 1 })).toBeNull();
        expect(measureOf(ONE, {}, { moves: [1, 2] })).toEqual([2]);
        expect(measureOf(null, {}, {})).toBeNull();
        expect(measureOf({ ...TWO, measure: () => [1] }, {}, {})).toBeNull();
    });

    it('解いたときに、端末の保存を読んで更新する（昔の保存にそのまま足せる）', () => {
        const stored = { bestMoves: { 3: 30 } };
        const store = { loadJson: (key, fallback) => stored[key] ?? fallback, saveJson: (key, value) => { stored[key] = value; } };
        const first = recordSolved(ONE, { size: 3 }, { moves: new Array(25).fill(0) }, store);
        expect(first).toMatchObject({ values: [25], best: [25], first: false, improved: [true] });
        expect(stored.bestMoves).toEqual({ 3: 25 });
        const other = recordSolved(ONE, { size: 4 }, { moves: [1] }, store);
        expect(other.first).toBe(true);
        expect(stored.bestMoves).toEqual({ 3: 25, 4: 1 });
        expect(recordSolved(ONE, { size: 3 }, { moves: null }, store)).toBeNull();
    });

    it('画面の一言', () => {
        expect(metricNote(null, 0)).toBe('');
        expect(metricNote({ first: true, best: [3], improved: [false] }, 0)).toBe('初めての記録');
        expect(metricNote({ first: false, best: [3], improved: [true] }, 0)).toBe('自己ベストを更新');
        expect(metricNote({ first: false, best: [3], improved: [false] }, 0)).toBe('自己ベスト 3');
    });
});

describe('「記録」の画面の一覧（recordList）', () => {
    const store = (saved) => ({ loadJson: (key, fallback) => saved[key] ?? fallback });
    const type = (records) => ({ records, generate: (seed, difficulty) => ({ size: { easy: 3, normal: 4, hard: 5 }[difficulty] + seed - 1, rows: [difficulty, String(seed)] }) });
    const ids = ['easy', 'normal', 'hard'];

    it('ステージがない種類は、難しさごとに出す（記録のある難しさだけ）', () => {
        expect(recordList(type(ONE), null, ids, store({ bestMoves: { 3: 20, 5: 60, 9: 1 } }))).toEqual([
            { difficulty: 'easy', stage: null, values: [{ label: '手数', value: 20 }] },
            { difficulty: 'hard', stage: null, values: [{ label: '手数', value: 60 }] }
        ]);
    });

    it('ステージのある種類は、面ごとに出す', () => {
        const stages = [{ difficulty: 'easy', seed: 0, label: '1' }, { difficulty: 'easy', seed: 1, label: '2' }];
        expect(recordList(type(TWO), stages, ids, store({ best: { 'easy/1': [10, 4] } }))).toEqual([
            { difficulty: 'easy', stage: stages[1], values: [{ label: '手数', value: 10 }, { label: '押した', value: 4 }] }
        ]);
    });

    it('記録欄のない種類と、記録がないときは空', () => {
        expect(recordList(type(undefined), null, ids, store({}))).toEqual([]);
        expect(recordList(type(ONE), null, ids, store({}))).toEqual([]);
    });
});
