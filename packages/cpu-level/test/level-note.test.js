import { expect, test } from 'vitest';
import { CPU_LEVELS, levelNoteText } from '../src/cpu-levels.js';

test('3つの強さに、24字以内の違いの1行がある', () => {
    for (const level of CPU_LEVELS) {
        expect(levelNoteText(level)).not.toBe('');
        expect([...levelNoteText(level)].length).toBeLessThanOrEqual(24);
    }
});

test('ゲーム固有の強さには、行を出さない', () => {
    expect(levelNoteText('greedy')).toBe('');
    expect(levelNoteText('toString')).toBe('');
});
