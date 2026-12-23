import { describe, it, expect } from 'vitest';
import { slidesIn } from '../public/js/game-view.js';

describe('駒の滑り', () => {
    it('攻め手が残らないぶつかりでは、守り手を滑らせない', () => {
        expect(slidesIn({ type: 'move' })).toBe(true);
        expect(slidesIn({ type: 'clash', outcome: 'win' })).toBe(true);
        expect(slidesIn({ type: 'clash', outcome: 'lose' })).toBe(false);
        expect(slidesIn({ type: 'clash', outcome: 'tie' })).toBe(false);
    });
});
