import { describe, it, expect, vi, beforeAll } from 'vitest';

let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] });
    UI = (await import('../public/js/ui.js')).default;
});

describe('1台で2人の番の交代', () => {
    it('番が替わった直後の連打は、次の人の向きにしない', () => {
        const sent = [];
        const ui = Object.create(UI.prototype);
        ui.lockedUntil = 0;
        ui.view = { you: 0 };
        ui.canChoose = () => true;
        ui.controller = { send: (command) => { sent.push(command.dir); ui.view = { you: 1 - ui.view.you }; } };
        ui.choose(1);
        ui.choose(1);
        expect(sent).toEqual([1]);
    });

    it('番が同じ人のままなら、続けて進める', () => {
        const sent = [];
        const ui = Object.create(UI.prototype);
        ui.lockedUntil = 0;
        ui.view = { you: 0 };
        ui.canChoose = () => true;
        ui.controller = { send: (command) => sent.push(command.dir) };
        ui.choose(1);
        ui.choose(0);
        expect(sent).toEqual([1, 0]);
    });
});
