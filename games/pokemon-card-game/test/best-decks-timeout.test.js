import { describe, it, expect, vi } from 'vitest';
import BestDecksScreen from '../public/js/ui/best-decks.js';

describe('最強デッキの読み込み', () => {
    it('返事が来なければ打ち切って、開き直すと読み直す', { timeout: 1000 }, async () => {
        const nodes = {};
        const node = (id) => (nodes[id] ??= { textContent: '', innerHTML: '', addEventListener() {} });
        vi.stubGlobal('document', { getElementById: node, querySelector: node });
        const fetchData = vi.fn(() => new Promise(() => {}));
        const screen = new BestDecksScreen({}, { show() {} }, { fetchData, timeoutMs: 20 });
        await screen.open();
        expect(node('best-list').innerHTML).toContain('結果を読み込めませんでした');
        await screen.open();
        expect(fetchData).toHaveBeenCalledTimes(2);
        vi.unstubAllGlobals();
    });
});
