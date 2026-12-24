import { describe, expect, it, vi } from 'vitest';

// ui.js を読み込んで使う分だけの、画面の代わり
const banner = { textContent: '', prepend: vi.fn(), classList: { add() {}, remove() {} } };
vi.stubGlobal('window', globalThis);
vi.stubGlobal('addEventListener', () => {});
vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('document', { querySelector: (s) => (s === '#banner' ? banner : null), createElement: () => ({}), querySelectorAll: () => [], addEventListener: () => {}, getElementById: () => null, documentElement: { style: { setProperty() {} }, classList: { add() {}, toggle() {} }, dataset: {} }, body: null });
const { default: UI } = await import('../public/js/ui.js');

describe('スコパの帯', () => {
    it('名前を渡すと、前に添える', () => {
        UI.prototype.banner.call({}, 'のスコパ！', 'scopa', 'CPU2');
        expect(banner.textContent).toBe('のスコパ！');
        expect(banner.prepend).toHaveBeenCalledWith(expect.objectContaining({ textContent: 'CPU2' }));
    });
});
