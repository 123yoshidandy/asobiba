import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';

vi.mock('../public/js/music.js', () => ({ music: { play() {}, unlock() {} } }));
vi.stubGlobal('location', { search: '', hostname: 'localhost', href: 'http://localhost/', origin: 'http://localhost' });
const { default: UI } = await import('../public/js/ui.js');

const dom = () => {
    const els = {};
    const el = (key) => (els[key] ??= { innerHTML: '', textContent: '', open: false, hidden: false, showModal() {} });
    vi.stubGlobal('document', { querySelector: el, getElementById: el, querySelectorAll: () => [] });
    return el;
};

const view = { you: 0, winners: [0, 1], players: [{ name: 'P0' }, { name: 'P1' }, { name: 'P2' }], phase: 'end',
    results: [0, 1, 2].map(seat => ({ seat, total: seat < 2 ? 10 : 1, food: 0 })) };

describe('同点の見出し', () => {
    it('結果のダイアログは「同点で勝ち」', () => {
        const el = dom();
        const ui = Object.assign(Object.create(UI.prototype), { view, recordLocalResult() {} });
        ui.showResult();
        expect(el('result-title').textContent).toBe('同点で勝ち');
        vi.unstubAllGlobals();
    });

    it('盤の下の文も「同点で勝ち」', () => {
        const el = dom();
        const ui = Object.assign(Object.create(UI.prototype), { view, controller: {}, myDecision: () => null, sel: {} });
        ui.renderPrompt();
        expect(JSON.stringify([el('prompt').innerHTML, el('actions').innerHTML, el('prompt-text').innerHTML])).toContain('同点で勝ちです');
        vi.unstubAllGlobals();
    });
});
