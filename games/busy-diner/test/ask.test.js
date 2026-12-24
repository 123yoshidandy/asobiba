import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import * as rules from '../public/js/game.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {}, stopBgm() {} } }));

describe('お盆が空のまま客を押したとき', () => {
    it('聞き直せない理由を出す', () => {
        const state = rules.createGame({ seed: 1 });
        while (!state.seats.some(Boolean)) rules.step(state);
        const seat = state.seats.findIndex(Boolean);
        const said = [];
        const ui = Object.assign(Object.create(UI.prototype), {
            state, playing: () => true, render() {}, updateHud() {}, toast: text => said.push(text)
        });
        ui.command({ type: 'serve', seat });
        Object.assign(state.seats[seat], { show: 0, left: rules.ASK_COST });
        ui.command({ type: 'serve', seat });
        expect(said).toEqual(['先に品をお盆にのせます', '待てる時間が少なく、聞き直せません']);
    });
});
