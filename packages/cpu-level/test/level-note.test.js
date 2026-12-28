import { afterEach, expect, test, vi } from 'vitest';
import { CPU_LEVELS, levelNoteText, mountLevelNote } from '../src/cpu-levels.js';

afterEach(() => vi.unstubAllGlobals());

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

test('欄がないときや、画面の代わりの簡単な要素のときは、何もしない', () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    expect(() => mountLevelNote(null)).not.toThrow();
    expect(() => mountLevelNote({ querySelectorAll: () => [] })).not.toThrow();
});
