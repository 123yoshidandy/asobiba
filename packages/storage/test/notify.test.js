import { describe, it, expect, vi, afterEach } from 'vitest';
import { notifyBrokenSave } from '../src/safe-storage.js';

describe('読み込めなかったときの知らせ', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

    it('画面がなければ何もしない', () => {
        expect(() => notifyBrokenSave()).not.toThrow();
    });

    it('知らせを出して、しばらくしたら消す', () => {
        vi.useFakeTimers();
        const shown = [];
        const note = { style: {}, setAttribute: vi.fn(), remove: () => shown.pop() };
        vi.stubGlobal('document', { body: { append: (el) => shown.push(el) }, createElement: () => note });
        notifyBrokenSave('読めません');
        expect(shown).toHaveLength(1);
        expect(note.textContent).toBe('読めません');
        vi.advanceTimersByTime(5000);
        expect(shown).toHaveLength(0);
    });
});
