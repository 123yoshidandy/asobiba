import { describe, it, expect } from 'vitest';
import { drawnAt } from '../public/js/board-pos.js';

describe('盤面で描く位置', () => {
    it('端より後ろは端に寄せ、出口をふさがない所まで下がったら印を付ける', () => {
        expect(drawnAt(120)).toEqual({ x: 120, behind: 0 });
        expect(drawnAt(-5)).toEqual({ x: 0, behind: 0 });
        expect(drawnAt(-80)).toEqual({ x: 0, behind: -1 });
        expect(drawnAt(280)).toEqual({ x: 200, behind: 1 });
    });
});
