import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';

const dom = () => {
    const els = {};
    const el = (key) => (els[key] ??= { innerHTML: '', textContent: '', showModal() {} });
    vi.stubGlobal('document', { querySelector: el, getElementById: el, querySelectorAll: () => [] });
    return el;
};

describe('結果の一覧の名前', () => {
    it('ぶつかった相手の名前を、HTML として読まれない形にする', () => {
        const el = dom();
        const players = [{ id: 0, name: 'P', outTurn: 3, out: 'tile' }, { id: 1, name: '<i>x', outTurn: null, out: null }];
        const view = { over: true, you: 1, winners: [1], players, events: [{ type: 'play', seat: 1, moves: [{ seat: 0, out: 'tile' }] }] };
        UI.prototype.showResult.call(Object.assign(Object.create(UI.prototype), { view }));
        expect(el('#result-list').innerHTML).toContain('&lt;i&gt;xのタイル');
        expect(el('#result-list').innerHTML).not.toContain('<i>');
        vi.unstubAllGlobals();
    });
});
