import { describe, it, expect } from 'vitest';
import { stubDom } from './fake-dom.js';

stubDom();
const { choosePrompt } = await import('../public/js/ui.js');

describe('競りにかける発電所を選ぶ番の文', () => {
    it('選べる札がないときや、お金が足りないときは、見送るように言う', () => {
        expect(choosePrompt([], 100, 9)).toContain('ありません。「見送る」');
        expect(choosePrompt([30, 35], 20, 9)).toContain('お金が足りず');
        expect(choosePrompt([15, 35], 20, 9)).toBe('競りにかける発電所を上から選ぶ');
        expect(choosePrompt([3, 4], 50, 1)).toBe('競りにかける発電所を上から選ぶ（最初の巡は必ず買う）');
    });
});
