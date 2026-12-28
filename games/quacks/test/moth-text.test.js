import { describe, it, expect } from 'vitest';
import { INGREDIENTS } from '../public/js/data.js';

describe('ドクロガの説明', () => {
    it('2人のときの決まりが書いてある', () => {
        expect(INGREDIENTS.K.effect).toContain('2人なら、相手と同じ数でもしずく1マス');
    });
});
