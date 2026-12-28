import { describe, it, expect, vi, beforeAll } from 'vitest';
import { makeGame } from './helpers.js';

const els = new Map();
const el = (id) => {
    if (!els.has(id)) els.set(id, { textContent: '', innerHTML: '', hidden: false, open: false, showModal() {} });
    return els.get(id);
};
let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('document', { getElementById: () => null, querySelector: el, querySelectorAll: () => [], addEventListener: () => {}, documentElement: { classList: { add() {}, toggle() {} } } });
    UI = (await import('../public/js/ui.js')).default;
});

describe('結果の窓', () => {
    it('観戦者には「もう一度」を出さない', () => {
        const ui = Object.create(UI.prototype);
        const players = ['A', 'B', 'C', 'D'].map((name, id) => ({ name, id }));
        Object.assign(ui, { results: [], controller: { isOnline: true } });
        ui.view = { phase: 'end', you: null, winners: [0, 2], levels: [3, 2], round: 4, players };
        ui.showResult();
        expect(el('#again').hidden).toBe(true);
    });
});

describe('ヒントの印', () => {
    it('ヒントを押すと、描き直したあとに、おすすめの札とボタンに印を付ける', () => {
        const ui = Object.create(UI.prototype);
        const order = [];
        const game = makeGame(1);
        const you = game.actors()[0];
        Object.assign(ui, {
            controller: { isOnline: false, game }, view: { you }, canPlay: () => true, canGive: () => false,
            renderHand: () => order.push('hand'), renderActions: () => order.push('actions'), markHint: () => order.push('mark')
        });
        ui.showHint();
        expect(ui.hint.command.type).toBeTruthy();
        expect(order).toEqual(['hand', 'actions', 'mark']);
    });
});
