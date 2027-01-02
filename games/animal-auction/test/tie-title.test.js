import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';

vi.mock('../public/js/music.js', () => ({ music: { play() {}, unlock() {} } }));

const dom = () => {
    const els = {};
    const el = (key) => (els[key] ??= { innerHTML: '', textContent: '', open: false, hidden: false, showModal() {} });
    vi.stubGlobal('document', { querySelector: el, getElementById: el, querySelectorAll: () => [] });
    return el;
};

describe('同点の見出し', () => {
    it('一部の人と同点の1位は「同点で勝ち」', () => {
        const el = dom();
        const players = [0, 1, 2].map(id => ({ id, name: `P${id}`, score: id < 2 ? 10 : 1, animals: [] }));
        const ui = Object.assign(Object.create(UI.prototype), { view: { you: 0, winners: [0, 1], players }, chips: () => '' });
        ui.showResult();
        expect(el('#result-title').textContent).toBe('同点で勝ち');
        vi.unstubAllGlobals();
    });
});
