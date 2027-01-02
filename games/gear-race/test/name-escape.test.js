import { describe, it, expect } from 'vitest';
import { carHtml } from '../public/js/art.js';

describe('車の読み上げ名', () => {
    it('名前で属性が切れない', () => {
        expect(carHtml(0, '', 'a"<b>&')).toContain('aria-label="a&quot;&lt;b&gt;&amp;"');
    });
});
