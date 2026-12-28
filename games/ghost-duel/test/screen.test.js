import { describe, it, expect } from 'vitest';

// 画面のコードを読むための、最小の代わり
const made = new Map();
const el = () => ({
    hidden: false, textContent: '', innerHTML: '', style: {}, open: false, addEventListener() {}, setAttribute() {}, showModal() {}, close() {}, focus() {},
    querySelector: () => null, querySelectorAll: () => [], classList: { add() {}, remove() {}, toggle() {} }
});
const byId = (id) => made.get(id) ?? made.set(id, el()).get(id);
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: byId, querySelector: byId, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');
const { createGameView } = await import('../public/js/game-view.js');
const { started, setBoard } = await import('./helpers.js');

describe('案内と見返し', () => {
    const ui = Object.create(UI.prototype);

    it('出口の良いおばけがいる番は、外へ出せることを知らせる', () => {
        const game = setBoard(started(), [[0, 'good', 0], [1, 'bad', 20]]);
        expect(ui.notice(createGameView(game, 0))).toContain('外へ出せます');
    });

    it('終局のあとの見返しは、並べる段階でも相手の正体を開く', () => {
        const view = createGameView(started(), 0);
        const past = { ...view, phase: 'setup', setup: view.setup };
        const screen = Object.assign(Object.create(UI.prototype), {
            view: { ...view, over: true, pieces: started().pieces }, picks: new Set(), selected: null, hint: null, anim: null, controller: {}
        });
        screen.renderBoard(past);
        expect(byId('#board').innerHTML).not.toContain('奥の正体の分からないおばけ');
        expect(byId('#board').innerHTML).toContain('奥の良いおばけ');
    });
});
