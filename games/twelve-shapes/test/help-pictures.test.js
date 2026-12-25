import { describe, it, expect } from 'vitest';
import { ORIENTATIONS, rotated, flipped } from '../public/js/shapes.js';
import { PUZZLES } from '../public/js/puzzles.js';
import { FRAME, FILLED, TURN } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('見本の3つの形は、重ならずに枠を埋める', () => {
        const cells = FILLED.flatMap(([name, o, x, y]) => ORIENTATIONS[name][o].map(([cx, cy]) => (y + cy) * FRAME.width + x + cx));
        expect(FILLED.every(([name, o, x]) => ORIENTATIONS[name][o].every(([cx]) => x + cx < FRAME.width))).toBe(true);
        expect([...cells].sort((a, b) => a - b)).toEqual(Array.from({ length: FRAME.width * FRAME.height }, (_, i) => i));
    });
    it('見本は、もんだいの答えにならない', () => {
        const used = FILLED.map(([name]) => name).sort().join('');
        expect(Object.values(PUZZLES).flat().map(p => [...p.pieces].sort().join(''))).not.toContain(used);
    });
    it('回した形と裏返した形は、もとと違う向き', () => {
        expect(rotated(TURN, 0)).toBeGreaterThan(0);
        expect(flipped(TURN, 0)).toBeGreaterThan(0);
    });
});
