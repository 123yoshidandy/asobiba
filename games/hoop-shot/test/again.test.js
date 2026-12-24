import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import * as rules from '../public/js/game.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {}, stopBgm() {} } }));

describe('続きから遊んだあとの「もう一度」', () => {
    it('タイトルの選択でなく、今の回と同じ遊び方で始める', () => {
        const ui = Object.assign(Object.create(UI.prototype), {
            rules, level: 'easy', mode: 'solo', state: { level: 'strong', mode: 'versus' },
            enter(state) { this.state = state; },
            addLog() {}
        });
        ui.startGame();
        expect(ui.state).toMatchObject({ level: 'strong', mode: 'versus' });
    });
});
