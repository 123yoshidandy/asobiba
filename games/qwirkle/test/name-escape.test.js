import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';

const dom = () => {
    const els = {};
    const el = (key) => (els[key] ??= { innerHTML: '', textContent: '', showModal() {} });
    vi.stubGlobal('document', { querySelector: el, getElementById: el, querySelectorAll: () => [] });
    return el;
};

describe('結果の見出しの名前', () => {
    it('記号を含む名前が、そのまま出る', () => {
        const el = dom();
        const view = { you: 0, winners: [1], players: [{ id: 0, name: 'P', score: 1, handCount: 1 }, { id: 1, name: 'A&B', score: 2, handCount: 0 }], endReason: 'out' };
        UI.prototype.openResult.call(Object.assign(Object.create(UI.prototype), { view }));
        expect(el('sheet-title').textContent).toBe('A&Bの勝ち');
        vi.unstubAllGlobals();
    });
});
