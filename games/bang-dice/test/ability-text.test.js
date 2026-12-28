import { describe, it, expect } from 'vitest';
import { CHARACTER_BY_ID } from '../public/js/characters.js';

describe('バート・キャシディの説明', () => {
    it('最後の1本は取れないことが書いてある', () => {
        expect(CHARACTER_BY_ID.bart.ability).toContain('最後の1本は不可');
    });
});
