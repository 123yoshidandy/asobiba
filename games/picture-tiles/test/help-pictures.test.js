import { describe, it, expect } from 'vitest';
import { bestWin } from '../public/js/game.js';
import { EXAMPLES } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('例の9枚は、どれもあがれる', () => {
        expect(bestWin([...EXAMPLES.win]).points).toBe(50);
        expect(bestWin([...EXAMPLES.group]).points).toBe(100);
        expect(bestWin([...EXAMPLES.pair]).points).toBe(60);
    });
});
