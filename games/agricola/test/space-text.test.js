import { describe, it, expect } from 'vitest';
import { spaceText, SPACES } from '../public/js/cards.js';

describe('行動の説明', () => {
    it('1人用の森は、毎ラウンド2と出す', () => {
        expect(spaceText('forest', true)).toBe('木がたまる（毎ラウンド2）');
        expect(spaceText('forest', false)).toBe(SPACES.forest.text);
    });
});
