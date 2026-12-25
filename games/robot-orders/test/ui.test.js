import { describe, it, expect, vi, beforeAll } from 'vitest';

let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] });
    UI = (await import('../public/js/ui.js')).default;
});

describe('対局の終わりの記録', () => {
    it('最後の動きを見せ終わる前でも、記録に送る', () => {
        const ui = Object.create(UI.prototype);
        const recorded = [];
        ui.view = { round: 3, phase: 'play' };
        ui.shownRound = 2;
        ui.controller = { getView: () => ({ round: 3, phase: 'end', lastRound: { round: 3 } }) };
        ui.startPlay = () => {};
        ui.render = () => {};
        ui.record = (view) => recorded.push(view.phase);
        ui.onUpdate();
        expect(recorded).toEqual(['end']);
    });
});
