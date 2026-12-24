// 連続ジャンプの途中の選びなおしと「待った」
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

// 画面の部品（DOM）を使わずに、操作の判断だけを確かめる
function midJumpUI(path, next = []) {
    const ui = Object.create(UI.prototype);
    Object.assign(ui, {
        view: { over: false, myTurn: true, board: [], moves: [], current: 0 },
        path: [...path],
        controller: { undo: vi.fn(() => false), send: vi.fn() },
        renderBoard: () => {},
        renderStatus: () => {},
        toast: vi.fn(),
        nextPoints: () => new Map(next.map(sq => [sq, true])),
        finishedMove: () => null
    });
    return ui;
}

describe('連続ジャンプの途中', () => {
    it('今いる駒を押すと、選びなおし', () => {
        const ui = midJumpUI([0, 2]);
        ui.onCell(2);
        expect(ui.path).toEqual([]);
        expect(ui.toast).not.toHaveBeenCalled();
    });

    it('今いる点が次の着地の点でもあるときは、着地を優先する', () => {
        const ui = midJumpUI([0, 2], [2]);
        ui.onCell(2);
        expect(ui.path).toEqual([0, 2, 2]);
    });

    it('「待った」は選びかけの取り消しだけで、手番は戻さない', () => {
        const ui = midJumpUI([0, 2]);
        ui.undo();
        expect(ui.path).toEqual([]);
        expect(ui.controller.undo).not.toHaveBeenCalled();
    });
});
