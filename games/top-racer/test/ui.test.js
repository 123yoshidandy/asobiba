import { describe, it, expect, vi, beforeAll } from 'vitest';

const count = { hidden: false, textContent: '2' };
let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('window', { addEventListener: () => {}, matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('document', { getElementById: (id) => (id === 'count' ? count : null), querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {}, documentElement: { classList: { add() {}, toggle() {} } } });
    UI = (await import('../public/js/ui.js')).default;
});

describe('数える表示', () => {
    it('対局の画面に入り直したら消える', () => {
        const ui = Object.create(UI.prototype);
        ui.countLeft = 0;
        ui.resetCount();
        expect(count.hidden).toBe(true);
    });
});

describe('結果の窓を閉じたあと', () => {
    const make = (phase) => {
        const ui = Object.create(UI.prototype);
        ui.state = { phase };
        ui.openDialog = vi.fn();
        return ui;
    };

    it('結果を出したあとなら、もう一度開ける', () => {
        const ui = make('over');
        ui.resultState = ui.state;
        expect(ui.reopenResult()).toBe(true);
        expect(ui.openDialog).toHaveBeenCalledTimes(1);
    });

    it('対局中と、結果をまだ出していないときは開かない', () => {
        const playing = make('play');
        playing.resultState = playing.state;
        expect(playing.reopenResult()).toBe(false);
        const waiting = make('over');
        waiting.resultState = { phase: 'over' }; // 前の回の結果
        expect(waiting.reopenResult()).toBe(false);
        expect(waiting.openDialog).not.toHaveBeenCalled();
    });
});
