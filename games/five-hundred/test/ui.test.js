import { describe, it, expect, vi, beforeAll } from 'vitest';

const elements = new Map();
const element = (selector) => {
    if (!elements.has(selector)) elements.set(selector, { innerHTML: '', className: '', hidden: false, disabled: false });
    return elements.get(selector);
};
let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, querySelector: element, querySelectorAll: () => [] });
    UI = (await import('../public/js/ui.js')).default;
});

describe('終局のあと', () => {
    it('結果を閉じても「結果」「もう一度」が残る', () => {
        const ui = Object.create(UI.prototype);
        ui.view = { phase: 'end', you: 0, turn: null };
        ui.display = { phase: 'end' };
        ui.queue = [];
        ui.timer = null;
        ui.renderActions();
        expect(element('#actions').innerHTML).toContain('data-end="result"');
        expect(element('#actions').innerHTML).toContain('data-end="again"');
    });
});
