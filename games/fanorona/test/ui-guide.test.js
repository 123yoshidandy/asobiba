import { describe, expect, it, vi } from 'vitest';
import { QUIET_LIMIT } from '../public/js/rules.js';

// ui.js を読み込んで使う分だけの、画面の代わり
const status = { textContent: '' };
vi.stubGlobal('window', globalThis);
vi.stubGlobal('addEventListener', () => {});
vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('document', { querySelector: (s) => (s === '#status' ? status : null), querySelectorAll: () => [], addEventListener: () => {}, getElementById: () => null, documentElement: { style: { setProperty() {} }, classList: { add() {}, toggle() {} }, dataset: {} }, body: null });
const { default: UI } = await import('../public/js/ui.js');

const statusAt = (quiet, chain = null) => {
    const ui = Object.assign(Object.create(UI.prototype), { selected: -1, choice: null, controller: { isOnline: true }, hotseat: () => false });
    ui.renderStatus({ over: false, myTurn: true, quiet, chain, moves: [], current: 0, players: [{ name: 'a' }, { name: 'b' }] });
    return status.textContent;
};

describe('取らない番の引き分けの案内', () => {
    it('残り10番以下で出る。数は、引き分けになるまでの取らない番の数', () => {
        expect(statusAt(QUIET_LIMIT - 11)).not.toContain('引き分け');
        expect(statusAt(QUIET_LIMIT - 10)).toContain('あと10番で引き分け');
        expect(statusAt(QUIET_LIMIT - 1)).toContain('あと1番で引き分け');
        expect(statusAt(QUIET_LIMIT - 1, { sq: 0 })).not.toContain('引き分け');
    });
});

describe('取り方の選択', () => {
    it('輪の付いた駒を押すと、その取り方を選ぶ', () => {
        const approach = { from: 1, to: 2, kind: 'approach', caps: [3] };
        const withdraw = { from: 1, to: 2, kind: 'withdraw', caps: [0] };
        const send = vi.fn();
        const ui = Object.assign(Object.create(UI.prototype), {
            selected: 1,
            choice: { from: 1, to: 2, moves: [approach, withdraw] },
            view: { over: false, myTurn: true, moves: [approach, withdraw], board: [], chain: null },
            controller: { send },
            render: vi.fn()
        });
        ui.onCell(0);
        expect(send).toHaveBeenCalledWith({ type: 'move', from: 1, to: 2, kind: 'withdraw' });
    });
});
