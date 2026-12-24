import { test, expect } from 'vitest';
import { message } from '../public/js/board.js';

test('終わったときに、理由も出す', () => {
    const view = { phase: 'end', winners: [0], locked: [true, true, false, false] };
    expect(message({ view, can: false, who: () => 'あなた' })).toContain('2列が閉じて');
    expect(message({ view: { ...view, locked: [false, false, false, false] }, can: false, who: () => 'あなた' })).toContain('失敗');
});
