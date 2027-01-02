import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';

const dom = () => {
    const els = {};
    const el = (key) => (els[key] ??= { innerHTML: '', textContent: '', showModal() {} });
    vi.stubGlobal('document', { querySelector: el, getElementById: el, querySelectorAll: () => [] });
    return el;
};

describe('直前の手の案内の名前', () => {
    it('HTML として読まれない形にする', () => {
        const el = dom();
        const view = { you: 0, table: [], hand: [], stockCount: 5, lastMove: { seat: 1, type: 'draw' }, players: [{ name: 'P' }, { name: '<i>x' }] };
        const ui = Object.assign(Object.create(UI.prototype), { view, active: () => true, work: { table: [], hand: [] }, picked: [], history: [], markHint() {} });
        ui.renderActions();
        expect(el('#actions').innerHTML).toContain('&lt;i&gt;x：山から引きました');
        vi.unstubAllGlobals();
    });
});
