// 手持ちから取られたときの知らせ
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

const toastOf = (you, seat) => {
    const view = { over: false, you, firstSeat: 0, players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], events: [{ type: 'removeHand', seat, victim: 1 - seat, seq: 1 }] };
    const ui = Object.create(UI.prototype);
    Object.assign(ui, { view, controller: { isOnline: false }, lastSeq: 0, toast: vi.fn(), myTurn: () => false });
    ui.playEvents(view, { over: false });
    return ui.toast.mock.calls[0][0];
};

describe('手持ちからのボーナス', () => {
    it('だれの手持ちから取ったかを知らせる', () => {
        expect(toastOf(0, 1)).toBe('CPUが、あなたの手持ちからも1つ取りました');
        expect(toastOf(0, 0)).toBe('あなたが、CPUの手持ちからも1つ取りました');
    });
});
