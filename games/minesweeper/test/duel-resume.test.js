import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import { setupDuel } from '../public/js/duel-ui.js';

describe('地雷取りの続き', () => {
    it('読めない保存を消すときは、知らせる', () => {
        const node = () => {
            const listeners = {};
            return {
                listeners, style: {}, dataset: {}, textContent: '', hidden: false,
                addEventListener(type, fn) { listeners[type] = fn; }, querySelectorAll: () => [], setAttribute() {}
            };
        };
        const els = {};
        vi.stubGlobal('window', { addEventListener() {} });
        vi.stubGlobal('ResizeObserver', class { observe() {} });
        vi.stubGlobal('MutationObserver', class { observe() {} });
        vi.stubGlobal('document', { body: node(), getElementById: (id) => (els[id] ??= node()), createElement: node, addEventListener() {}, querySelectorAll: () => [] });
        const data = new Map([['minesweeper.duel', JSON.stringify({ seed: 1, commands: [-1] })]]);
        vi.stubGlobal('localStorage', { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) });
        setupDuel({});
        els['duel-resume'].listeners.click();
        expect(els['duel-record'].textContent).toBe('続きのデータを読み込めませんでした。新しく始めてください');
        vi.unstubAllGlobals();
    });
});
