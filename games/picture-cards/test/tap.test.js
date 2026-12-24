// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('選んだ札をもう一度押して出す', () => {
    it('続けざまの2回目では出さず、間を置いて押すと出す', () => {
        const ui = Object.create(UI.prototype);
        const send = vi.fn();
        Object.assign(ui, {
            picked: null, target: null, view: { hand: ['AS'], field: [] },
            controller: { send }, canPlay: () => true, renderAll() {}
        });
        ui.pickCard('AS', { detail: 1 });
        ui.pickCard('AS', { detail: 2 });
        expect(send).not.toHaveBeenCalled();
        ui.pickGuardUntil = 0;
        ui.pickCard('AS', { detail: 1 });
        expect(send).toHaveBeenCalledWith({ type: 'play', card: 'AS', target: null });
    });
});
