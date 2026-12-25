import { describe, it, expect, vi, beforeAll } from 'vitest';

const elements = new Map();
const element = (selector) => {
    if (!elements.has(selector)) elements.set(selector, { innerHTML: '', textContent: '', showModal: () => {}, scrollHeight: 0 });
    return elements.get(selector);
};
let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, querySelector: element, querySelectorAll: () => [] });
    UI = (await import('../public/js/ui.js')).default;
});

describe('帯と履歴', () => {
    it('回と課題を分けて出し、履歴の回の見出しに印を付ける', () => {
        const ui = Object.create(UI.prototype);
        ui.display = { phase: 'draw', round: 6, rounds: 7 };
        ui.renderTop();
        expect(element('#round-info').innerHTML).toContain('<span class="contract">3枚組×1＋4枚続き×2</span>');
        ui.view = { logs: ['第1回', 'Aの上がり'] };
        ui.showLog();
        expect(element('#log').innerHTML).toContain('<li class="head">第1回</li>');
    });
});
