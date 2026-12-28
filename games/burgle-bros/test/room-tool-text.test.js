import { describe, it, expect } from 'vitest';
import { ROOMS, TOOLS } from '../public/js/data.js';

describe('部屋と道具の説明', () => {
    it('落ちる階と、煙幕が効く階がわかる', () => {
        expect(ROOMS.walkway.text).toContain('2階・3階');
        expect(TOOLS.smoke.text).toContain('使った階の見張り');
    });
});
