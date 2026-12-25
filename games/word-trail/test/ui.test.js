import { describe, it, expect, vi, beforeAll } from 'vitest';

const finishButton = { textContent: 'もう一度押す' };
let UI;
beforeAll(async () => {
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => finishButton, querySelectorAll: () => [] });
    vi.stubGlobal('MutationObserver', class { observe() {} });
    UI = (await import('../public/js/ui.js')).default;
});

describe('前の対局を引きずらない', () => {
    it('「終わる」の1回目は、取り消すと残らない', () => {
        const ui = Object.create(UI.prototype);
        ui.armed = 123;
        ui.disarmFinish();
        expect(ui.armed).toBeNull();
        expect(finishButton.textContent).toBe('終わる');
    });

    it('「もう一度」は、遊んだ回の大きさと遊び方で始める', () => {
        const ui = Object.create(UI.prototype);
        const started = [];
        ui.settings = { size: 'normal', mode: 'free' };
        ui.session = { mode: 'timed', game: { size: 'small' } };
        ui.newGame = (setup) => started.push(setup);
        ui.again();
        expect(started).toEqual([{ size: 'small', mode: 'timed' }]);
    });
});
