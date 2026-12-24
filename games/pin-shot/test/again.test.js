import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {}, stopBgm() {} } }));

const started = (state) => {
    const ui = Object.assign(Object.create(UI.prototype), {
        level: 'easy', stage: 3, state,
        enter(next) { this.state = next; },
        addLog() {}
    });
    ui.startGame();
    return ui.state;
};

describe('続きから遊んだあとの「もう一度」「次の面」', () => {
    it('タイトルの選択でなく、今の回と同じ難しさで始める', () => {
        expect(started({ level: 'strong', stage: 3 })).toMatchObject({ level: 'strong', stage: 3 });
    });

    it('タイトルからは、選んだ難しさで始める', () => {
        expect(started(null)).toMatchObject({ level: 'easy', stage: 3 });
    });
});
