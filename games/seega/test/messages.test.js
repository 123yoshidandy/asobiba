// 断るときと、駒を取り除いたときの知らせ
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import { ptOf, CELLS } from '../public/js/rules.js';
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

function uiOf(view, extra = {}) {
    const ui = Object.create(UI.prototype);
    Object.assign(ui, { view, controller: { isOnline: false }, lastSeq: 0, selected: null, toast: vi.fn(), render: () => {}, ...extra });
    return ui;
}

describe('続けて動かすときに、取れないマスを押す', () => {
    it('隣の空きには、取れるマスだけだと知らせる', () => {
        const board = Array(CELLS).fill(0);
        const chain = ptOf('c3');
        board[chain] = 1;
        const view = { over: false, myTurn: true, step: 'move', board, chain, current: 0, firstSeat: 0, legal: { place: [], moves: [{ from: chain, to: ptOf('c4') }], remove: [] } };
        const ui = uiOf(view, { selected: chain });
        ui.onPoint(ptOf('b3'));
        expect(ui.toast).toHaveBeenLastCalledWith('続けて動かせるのは、相手の駒を取れるマスだけです');
        ui.onPoint(ptOf('a1'));
        expect(ui.toast).toHaveBeenLastCalledWith('縦か横の隣のマスへだけ動かせます');
    });
});

describe('駒を取り除いた知らせ', () => {
    const toastOf = ({ you, players, seat }) => {
        const view = { over: false, you, firstSeat: 0, phase: 'move', players, events: [{ type: 'remove', seat, pt: 0, seq: 1 }] };
        const ui = uiOf(view, { myTurn: () => false });
        ui.playEvents(view, { phase: 'move', over: false });
        return ui.toast.mock.calls[0][0];
    };
    const vsCpu = [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }];

    it('CPU 戦は、主語と取られる側を分ける', () => {
        expect(toastOf({ you: 0, players: vsCpu, seat: 1 })).toBe('CPUは動けないので、あなたの駒を1つ取り除きました');
        expect(toastOf({ you: 0, players: vsCpu, seat: 0 })).toBe('あなたは動けないので、CPUの駒を1つ取り除きました');
    });

    it('2人で1台は、駒の色で呼ぶ', () => {
        const two = [{ name: '白', isCPU: false }, { name: '黒', isCPU: false }];
        expect(toastOf({ you: 1, players: two, seat: 1 })).toBe('黒は動けないので、白の駒を1つ取り除きました');
    });
});
