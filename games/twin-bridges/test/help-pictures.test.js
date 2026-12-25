import { describe, it, expect } from 'vitest';
import { board, winPath } from '../public/js/board.js';
import { SIZE, RED, BLUE, CROSS, spotAt, ownerOf } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('見本の盤は、赤だけがつながっている', () => {
        expect([...RED, ...BLUE].every(p => spotAt(p) >= 0)).toBe(true);
        expect(new Set([...RED, ...BLUE].map(spotAt)).size).toBe(RED.length + BLUE.length);
        const owner = ownerOf(RED, BLUE);
        expect(winPath(owner, 0, SIZE)).not.toBeNull();
        expect(winPath(owner, 1, SIZE)).toBeNull();
    });
    it('1か所の橋は、赤と青で向きが直角（1本しか架からない）', () => {
        const [red, blue] = board(SIZE).points[spotAt(CROSS)].ends;
        expect(red).toEqual([[3, 4], [5, 4]]);
        expect(blue).toEqual([[4, 3], [4, 5]]);
    });
});
