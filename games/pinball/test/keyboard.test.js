import { describe, it, expect } from 'vitest';
import { createGame } from '../public/js/game.js';

// 画面のコードを読むための、最小の代わり
const el = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, style: { setProperty() {} }, querySelector: () => null, querySelectorAll: () => [] });
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');

const setup = () => {
    const ui = Object.create(UI.prototype);
    Object.assign(ui, { game: createGame(1), paused: false, inRace: false, pointers: new Map(), gameActive: () => !ui.paused });
    return ui;
};
const key = (code, extra = {}) => ({ code, repeat: false, preventDefault() {}, ...extra });

describe('キーボード', () => {
    it('Z・矢印・/ でフリッパー、Space でスプリング。押しっぱなしの繰り返しは数えない', () => {
        const ui = setup();
        ui.onKeyDown(key('KeyZ'));
        ui.onKeyDown(key('KeyZ', { repeat: true }));
        ui.onKeyDown(key('Slash'));
        expect(ui.game.controls).toEqual({ left: true, right: true });
        expect(ui.game.log).toHaveLength(2);
        ui.onKeyDown(key('ArrowLeft'));
        ui.onKeyUp(key('KeyZ'));
        expect(ui.game.controls.left).toBe(true);   // ← をまだ押している
        ui.onKeyUp(key('ArrowLeft'));
        ui.onKeyUp(key('Slash'));
        expect(ui.game.controls).toEqual({ left: false, right: false });
        ui.onKeyDown(key('Space'));
        expect(ui.game.charging).toBe(true);
        ui.onKeyUp(key('Space'));
        expect(ui.game.phase).toBe('play');
    });

    it('指と同じ役を押しているときは、両方離すまで離さない', () => {
        const ui = setup();
        ui.pointers.set(1, 'left');
        ui.press('left', true);
        ui.onKeyDown(key('KeyZ'));
        ui.onKeyUp(key('KeyZ'));
        expect(ui.game.controls.left).toBe(true);
        ui.lift(1);
        expect(ui.game.controls.left).toBe(false);
    });

    it('画面を離れたら離した扱い（スプリングは打ち出さない）。止めている間と入力欄では何もしない', () => {
        const ui = setup();
        ui.onKeyDown(key('KeyZ'));
        ui.onKeyDown(key('Space'));
        ui.releaseKeys();
        expect(ui.game.controls.left).toBe(false);
        expect(ui.game.charging).toBe(false);
        expect(ui.game.phase).toBe('ready');
        expect(ui.pointers.size).toBe(0);
        ui.onKeyDown(key('KeyZ', { target: { tagName: 'INPUT' } }));
        ui.paused = true;
        ui.onKeyDown(key('KeyZ'));
        expect(ui.game.controls.left).toBe(false);
    });
});
