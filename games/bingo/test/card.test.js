import { describe, it, expect } from 'vitest';
import { createRandom } from '../public/js/random.js';
import {
    generateCells, freshMarks, FREE_CELL, LINES, patternsOf, completePatterns, needOf, reachCells, letterOf, ballLabel, columnOf, normalizeMode
} from '../public/js/card.js';

describe('カード', () => {
    it('列ごとの範囲（B 1〜15 … O 61〜75）から、重ならずに5つずつ。中央はフリー', () => {
        for (let seed = 1; seed <= 50; seed++) {
            const cells = generateCells(createRandom(seed));
            expect(cells).toHaveLength(25);
            expect(cells[FREE_CELL]).toBe(0);
            for (let c = 0; c < 5; c++) {
                const column = [0, 1, 2, 3, 4].map(r => cells[r * 5 + c]).filter(n => n > 0);
                expect(new Set(column).size).toBe(column.length);
                column.forEach(n => expect(columnOf(n)).toBe(c));
            }
            expect(cells.filter(n => n > 0)).toHaveLength(24);
        }
    });

    it('同じシードなら同じカード、違うシードなら違うカード', () => {
        expect(generateCells(createRandom(7))).toEqual(generateCells(createRandom(7)));
        expect(generateCells(createRandom(7))).not.toEqual(generateCells(createRandom(8)));
    });

    it('呼び名（B-12）と列', () => {
        expect(letterOf(1)).toBe('B');
        expect(letterOf(15)).toBe('B');
        expect(letterOf(16)).toBe('I');
        expect(letterOf(45)).toBe('N');
        expect(letterOf(60)).toBe('G');
        expect(letterOf(75)).toBe('O');
        expect(ballLabel(12)).toBe('B-12');
    });

    it('形：縦横斜めの12本・四隅・全部', () => {
        expect(LINES).toHaveLength(12);
        expect(patternsOf('line')).toHaveLength(12);
        expect(patternsOf('corners')).toEqual([[0, 4, 20, 24]]);
        expect(patternsOf('blackout')[0]).toHaveLength(25);
        expect(normalizeMode('なにか')).toBe('line');
    });

    it('そろった形・あと何マス・リーチ', () => {
        const marks = freshMarks();
        expect(needOf(marks, 'line')).toBe(4);            // 中央を通る線は、フリーのぶん4マス
        expect(needOf(marks, 'corners')).toBe(4);
        expect(needOf(marks, 'blackout')).toBe(24);
        [0, 1, 2, 3].forEach(i => { marks[i] = true; });
        expect(reachCells(marks, 'line')).toContain(4);
        expect(needOf(marks, 'line')).toBe(1);
        expect(completePatterns(marks, 'line')).toEqual([]);
        marks[4] = true;
        expect(completePatterns(marks, 'line')).toEqual([0]);
        expect(needOf(marks, 'line')).toBe(0);
    });

    it('斜めと、フリーを使った線がそろう', () => {
        const marks = freshMarks();
        [0, 6, 18, 24].forEach(i => { marks[i] = true; });
        expect(completePatterns(marks, 'line')).toEqual([10]);
        const middle = freshMarks();
        [10, 11, 13, 14].forEach(i => { middle[i] = true; });
        expect(completePatterns(middle, 'line')).toEqual([2]);
    });
});
