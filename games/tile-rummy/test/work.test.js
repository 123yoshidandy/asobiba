import { describe, it, expect } from 'vitest';
import { createWork, moveTiles, isChanged, freshPoints, valuesOf, setProblem } from '../public/js/work.js';

const view = (over = {}) => ({ table: [['R3b', 'R4b', 'R5b']], hand: ['R6a', 'B2a', 'G9a', 'G10a', 'G11a', 'J1'], ...over });

describe('作業中の場（番の間の組み替え）', () => {
    it('手札のタイルを、組に足すと、並び直す', () => {
        const v = view();
        const work = createWork(v);
        expect(isChanged(work, v)).toBe(false);
        expect(moveTiles(work, ['R6a'], { set: 0 }).ok).toBe(true);
        expect(work.table[0]).toEqual(['R3b', 'R4b', 'R5b', 'R6a']);
        expect(work.hand).not.toContain('R6a');
        expect(isChanged(work, v)).toBe(true);
    });

    it('新しい組を作り、そこから手札に戻せる。もとから場にあったタイルは戻せない', () => {
        const v = view();
        const work = createWork(v);
        moveTiles(work, ['G11a', 'G9a', 'G10a'], { newSet: true });
        expect(work.table[1]).toEqual(['G9a', 'G10a', 'G11a']);
        expect(moveTiles(work, ['G9a'], { hand: true }).ok).toBe(true);
        expect(work.table[1]).toEqual(['G10a', 'G11a']);
        expect(work.hand).toContain('G9a');
        const refused = moveTiles(work, ['R3b'], { hand: true });
        expect(refused.ok).toBe(false);
        expect(work.table[0]).toContain('R3b');
    });

    it('組から動かして空になった組は、なくなる。組にならない並びは、足した順のまま置く', () => {
        const work = createWork(view());
        moveTiles(work, ['R3b', 'R4b', 'R5b'], { newSet: true });
        expect(work.table.length).toBe(1);
        moveTiles(work, ['B2a'], { set: 0 });
        expect(work.table[0]).toEqual(['R3b', 'R4b', 'R5b', 'B2a']);
        expect(valuesOf(work.table[0])).toBe(null);
    });

    it('持っていないタイルや、ない組への移動は断る', () => {
        const work = createWork(view());
        expect(moveTiles(work, ['O13a'], { newSet: true }).ok).toBe(false);
        expect(moveTiles(work, ['B2a'], { set: 5 }).ok).toBe(false);
        expect(work.hand.length).toBe(6);
    });

    it('最初の出しの合計は、手札だけで作った、組になっている組の数字の合計', () => {
        const work = createWork(view());
        moveTiles(work, ['G9a', 'G10a', 'G11a'], { newSet: true });
        expect(freshPoints(work)).toBe(30);
        moveTiles(work, ['J1'], { set: 1 });
        expect(freshPoints(work)).toBe(30 + 12);
        moveTiles(work, ['R6a'], { set: 0 });
        expect(freshPoints(work)).toBe(42);   // もとからの組に足したものは、数えない
    });

    it('ジョーカーが表す数字を返す', () => {
        expect(valuesOf(['R5a', 'J1', 'R7a'])).toEqual([5, 6, 7]);
    });

    it('組にならない理由を、どの組かが分かる文で返す', () => {
        expect(setProblem(['R3a', 'R4a', 'R5a'])).toBe(null);
        expect(setProblem(['R3a', 'R4a'])).toBe('2枚だけの組があります（3枚から）');
        expect(setProblem(['R7a', 'R7b', 'B7a'])).toBe('7の組：赤が2枚あります');
        expect(setProblem(['R3a', 'R4a', 'R8a'])).toBe('赤の組：5が抜けています');
        expect(setProblem(['R3a', 'B4a', 'G9a'])).toBe('色も数字もそろわない組があります');
    });
});
