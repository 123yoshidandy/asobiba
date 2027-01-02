import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import { showResult } from '../public/js/ui/sheets.js';

describe('決着のダイアログの読み上げ名', () => {
    it('変換した文字のままにしない', () => {
        let label = '';
        const dialog = {
            dataset: {}, open: true, showModal() {}, close() {},
            setAttribute: (key, value) => { label = value; },
            querySelector: (selector) => (selector === '.result-title' ? { textContent: 'A&Bの勝ち' } : selector === 'p' ? { textContent: '理由' } : null)
        };
        showResult(dialog, { title: 'A&amp;Bの勝ち', message: '理由', buttons: [] });
        expect(label).toBe('A&Bの勝ち。理由');
    });
});
