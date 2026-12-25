import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import * as rules from '../public/js/game.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {}, stopBgm() {} } }));

describe('続きから遊んだあとの「もう一度」', () => {
    it('タイトルの選択でなく、今の回と同じ遊び方で始める', () => {
        const ui = Object.assign(Object.create(UI.prototype), {
            rules, level: 'easy', state: { level: 'strong' },
            enter(state) { this.state = state; },
            addLog() {}
        });
        ui.startGame();
        expect(ui.state).toMatchObject({ level: 'strong' });
    });
});

describe('次の回に入るとき', () => {
    it('前の回の狙いと指を、土台が入力を送る前に忘れる', () => {
        const base = Object.getPrototypeOf(UI.prototype);
        let seen;
        const spy = vi.spyOn(base, 'enter').mockImplementation(function enter() { seen = [this.aim, this.drag]; });
        const ui = Object.assign(Object.create(UI.prototype), { aim: 40, drag: { x: 40 } });
        ui.enter({});
        expect(seen).toEqual([null, null]);
        spy.mockRestore();
    });
});
