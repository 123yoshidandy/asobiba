import { describe, it, expect, vi, beforeAll } from 'vitest';

let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {}, documentElement: { classList: { add() {}, toggle() {} } } });
    UI = (await import('../public/js/ui.js')).default;
});

describe('撃つ・早送りの二度押し', () => {
    it('撃った直後は早送りしない', () => {
        const ui = Object.create(UI.prototype);
        const anim = {};
        Object.assign(ui, { anim, queue: [], lockedUntil: Date.now() + 400 });
        ui.skip();
        expect(ui.anim).toBe(anim);
    });

    it('最後の弾を見せている間にも成績を残す', () => {
        const ui = Object.create(UI.prototype);
        const record = vi.fn();
        Object.assign(ui, { anim: {}, recordLocalResult: record });
        ui.finishGame();
        expect(record).toHaveBeenCalled();
    });
});
