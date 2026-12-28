// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('下見してから決める', () => {
    const view = { isMyTurn: true, currentPlayerId: 0, holding: { number: 5 }, table: [], poolCount: 3 };
    const setup = () => {
        const send = vi.fn();
        const ui = Object.assign(Object.create(UI.prototype), {
            pending: null, renderGame: () => {}, controller: { getView: () => view, send }
        });
        return { ui, send };
    };

    it('1回目は送らず、同じ所の2回目で送る', () => {
        const { ui, send } = setup();
        ui.tapMove('place:0:1', { type: 'place', row: 0, col: 1 }, '');
        expect(send).not.toHaveBeenCalled();
        ui.tapMove('place:0:1', { type: 'place', row: 0, col: 1 }, '');
        expect(send).toHaveBeenCalledWith({ type: 'place', row: 0, col: 1 });
    });

    it('別の所を押すと、下見が移る', () => {
        const { ui, send } = setup();
        ui.tapMove('place:0:1', { type: 'place', row: 0, col: 1 }, '');
        ui.tapMove('discard', { type: 'discard' }, '');
        expect(send).not.toHaveBeenCalled();
        expect(ui.pending.key).toBe('discard');
    });
});
