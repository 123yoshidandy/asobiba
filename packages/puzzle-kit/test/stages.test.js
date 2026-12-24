import { describe, expect, it } from 'vitest';
import { stagesProblem, stageList, inGroup, stageById, stagePlan, normalizeCleared, markCleared, firstOpen, nextStage, stageIdOf, pressStage } from '../client/js/stages.js';

const type = {
    id: 'sample',
    stages: [
        { difficulty: 'easy', seed: 0 }, { difficulty: 'easy', seed: 1 }, { difficulty: 'easy', seed: 2 },
        { difficulty: 'normal', seed: 0, label: 'N' }, { difficulty: 'normal', seed: 1 }
    ]
};

describe('ステージ', () => {
    it('決まりに合わなければ理由を返す。ステージがない種類は null', () => {
        expect(stagesProblem(undefined)).toBeNull();
        expect(stagesProblem(type.stages)).toBeNull();
        expect(stagesProblem([])).toMatch(/配列/);
        expect(stagesProblem([{ difficulty: 'x', seed: 0 }])).toMatch(/difficulty/);
        expect(stagesProblem([{ difficulty: 'easy', seed: 1.5 }])).toMatch(/seed/);
        expect(stagesProblem([{ difficulty: 'easy', seed: 0 }, { difficulty: 'easy', seed: 0 }])).toMatch(/重なって/);
        expect(stageList({ id: 'a' })).toBeNull();
        expect(stageList({ id: 'a', stages: [] })).toBeNull();
    });

    it('一覧は id・番号（難しさごと）・名前を持つ', () => {
        const list = stageList(type);
        expect(list.map(s => s.id)).toEqual(['easy:0', 'easy:1', 'easy:2', 'normal:0', 'normal:1']);
        expect(list.map(s => s.label)).toEqual(['1', '2', '3', 'N', '2']);
        expect(inGroup(list, 'normal').map(s => s.number)).toEqual([1, 2]);
        expect(stageById(list, 'easy:1').seed).toBe(1);
        expect(stageById(list, 'zzz')).toBeNull();
        expect(stagePlan(type, list[3])).toEqual([{ type: 'sample', difficulty: 'normal', seed: 0 }]);
        expect(stageIdOf('hard', 7)).toBe('hard:7');
    });

    it('クリア済みの保存は、壊れていても読め、初めてのときだけ true', () => {
        expect(normalizeCleared(null)).toEqual({});
        expect(normalizeCleared({ cleared: 'x' })).toEqual({});
        expect(normalizeCleared({ cleared: { 'easy:0': 1, 'easy:1': 0 } })).toEqual({ 'easy:0': 1 });
        const cleared = {};
        expect(markCleared(cleared, 'easy:0')).toBe(true);
        expect(markCleared(cleared, 'easy:0')).toBe(false);
    });

    it('次の面：まだの最初の面（全部済みなら最初）、同じ難しさの次（最後は null）', () => {
        const list = stageList(type);
        expect(firstOpen(list, {}, 'easy').id).toBe('easy:0');
        expect(firstOpen(list, { 'easy:0': 1, 'easy:2': 1 }, 'easy').id).toBe('easy:1');
        expect(firstOpen(list, { 'easy:0': 1, 'easy:1': 1, 'easy:2': 1 }, 'easy').id).toBe('easy:0');
        expect(firstOpen(list, {}, 'hard')).toBeNull();
        expect(nextStage(list, 'easy:0').id).toBe('easy:1');
        expect(nextStage(list, 'easy:2')).toBeNull();
        expect(nextStage(list, 'normal:1')).toBeNull();
        expect(nextStage(list, 'zzz')).toBeNull();
    });
});

describe('面を押したときの確かめ', () => {
    const press = (armed, id, options) => pressStage(armed, id, { hasSave: true, now: 1000, guardMs: 450, ...options });

    it('解きかけがなければ、1回で始める', () => {
        expect(press(null, 'easy:0', { hasSave: false }).armed).toBeNull();
    });

    it('解きかけがあれば、同じ面をもう一度押すと始める。別の面は、そちらが1回目', () => {
        const first = press(null, 'easy:0').armed;
        expect(first).toEqual({ id: 'easy:0', at: 1000 });
        expect(press(first, 'easy:1', { now: 2000 }).armed).toEqual({ id: 'easy:1', at: 2000 });
        expect(press(first, 'easy:0', { now: 2000 }).armed).toBeNull();
    });

    it('指の二度押しは数えず、キーボードは待たせない', () => {
        const first = press(null, 'easy:0').armed;
        expect(press(first, 'easy:0', { now: 1100, pointer: true }).armed).toBe(first);
        expect(press(first, 'easy:0', { now: 1100 }).armed).toBeNull();
    });
});
