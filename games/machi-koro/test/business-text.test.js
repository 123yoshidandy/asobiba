import { describe, it, expect } from 'vitest';
import { ESTABLISHMENTS } from '../public/js/cards.js';

describe('ビジネスセンターの説明', () => {
    it('出す施設も、もらう施設も、紫以外だとわかる', () => {
        expect(ESTABLISHMENTS.business.text).toContain('紫以外の施設を1つずつ');
    });
});
