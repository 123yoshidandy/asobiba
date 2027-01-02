import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import * as rules from '../public/js/game.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {}, stopBgm() {} } }));

const setup = () => {
    const state = rules.createGame({ seed: 1 });
    for (let i = 0; i < 400; i++) rules.step(state);
    const seat = state.seats.findIndex(s => s?.mood === 'wait');
    state.seats[seat].show = 0;
    state.seats[seat].order = ['rice', 'soup'];
    state.tray = ['tea'];
    const ui = Object.assign(Object.create(UI.prototype), {
        state, playing: () => true, render() {}, updateHud() {}, onEvent() {}, toast() {}
    });
    return { ui, state, seat };
};

describe('席の二度押し', () => {
    it('違う品を出した直後の2回目は、聞き直し（4秒の支払い）にしない', () => {
        const { ui, state, seat } = setup();
        ui.command({ type: 'serve', seat });
        const left = state.seats[seat].left;
        ui.command({ type: 'serve', seat });
        expect(state.seats[seat].left).toBe(left);
        expect(state.seats[seat].asked).toBe(false);
    });

    it('少し間を置けば、聞き直せる', () => {
        const { ui, state, seat } = setup();
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        ui.command({ type: 'serve', seat });
        now.mockReturnValue(1500);
        ui.command({ type: 'serve', seat });
        expect(state.seats[seat].asked).toBe(true);
        now.mockRestore();
    });
});
