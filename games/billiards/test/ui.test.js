import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

// 画面のコードを読むための、最小の代わり
const el = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, style: { setProperty() {} }, querySelector: () => null, querySelectorAll: () => [] });
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');

describe('打つ操作が届かなかったとき', () => {
    it('返事待ちでなくなれば、打数が同じでも打てる状態に戻す', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 });
        const view = createGameView(game, game.current);
        const ui = Object.create(UI.prototype);
        const controller = { isOnline: true, awaitingResponse: true, getView: () => view };
        Object.assign(ui, { controller, view, seenShot: view.shotSeq, lastSeq: view.eventSeq, sentShot: view.shotSeq, showEndButtons() {}, collectLog() {} });
        const render = () => { try { ui.render(); } catch { /* 描画の先は調べない */ } };
        render();
        expect(ui.sentShot).toBe(view.shotSeq);
        controller.awaitingResponse = false;
        render();
        expect(ui.sentShot).toBeNull();
    });
});

describe('対局を始め直したとき', () => {
    it('前の対局と同じ「打数:手番」でも、手球の置き場所が入る', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 });
        const view = createGameView(game, game.current);
        const controller = { getView: () => view, stop() {} };
        const ui = Object.create(UI.prototype);
        Object.assign(ui, { controller: null, power: 50, renderer: { resize() {} }, collectLog() {}, renderScores() {}, renderTurn() {}, renderControls() {}, showEndButtons() {} });
        for (let i = 0; i < 2; i++) {
            ui.beginGame(controller);
            expect(ui.cuePos).not.toBeNull();
        }
    });
});
