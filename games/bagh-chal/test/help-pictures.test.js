import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('どの場面も、盤の SVG を含む（動ける先・取れる駒は rules.js の関数で計算している）', () => {
        for (const name of ['start', 'place', 'goat', 'step', 'jump', 'lines', 'trap']) {
            const html = pic(name);
            expect(html, name).toContain('<svg class="bgboard');
            expect(html, name).toContain('pic-cap');
        }
    });

    it('追いつめた図は、トラが動けない印が付く。飛び越えの図は、取られたヤギの点に×が付く', () => {
        expect(pic('trap')).toContain('win-ring');
        expect(pic('jump')).toContain('class="taken"');
        expect(pic('place')).toContain('class="dot"');
    });
});
