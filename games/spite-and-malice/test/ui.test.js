// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

const pile = slot => ({ dataset: { zone: 'mine-discard', slot: String(slot) } });
const setup = () => {
    const ui = Object.create(UI.prototype);
    const send = vi.fn();
    Object.assign(ui, {
        sel: { from: 'hand', card: 'AS', slot: null }, discardPick: null, hint: null, view: { you: 0 },
        display: { players: [{ discards: [['KS'], [], [], []] }] },
        controller: { send }, canAct: () => true, renderAll() {}
    });
    return { ui, send };
};

describe('捨てる前の確かめ', () => {
    it('1回目は光らせるだけで、同じ山をもう一度押すと捨てる。続けざまの2回目は無視する', () => {
        const { ui, send } = setup();
        ui.tapMine(pile(0), { detail: 1 });
        ui.tapMine(pile(0), { detail: 2 });
        expect(send).not.toHaveBeenCalled();
        ui.discardPick.guardUntil = 0;
        ui.tapMine(pile(0), { detail: 1 });
        expect(send).toHaveBeenCalledWith({ type: 'discard', card: 'AS', to: 0 });
    });

    it('空の山も同じ。別の山を押すと、捨て先が移る', () => {
        const { ui, send } = setup();
        ui.tapMine(pile(0), { detail: 0 });
        ui.tapMine(pile(1), { detail: 0 });
        expect(send).not.toHaveBeenCalled();
        ui.tapMine(pile(1), { detail: 0 });
        expect(send).toHaveBeenCalledWith({ type: 'discard', card: 'AS', to: 1 });
    });

    it('札を選び直すと、確かめからやり直す', () => {
        const { ui, send } = setup();
        ui.tapMine(pile(0), { detail: 0 });
        ui.sel = { ...ui.sel };
        ui.tapMine(pile(0), { detail: 0 });
        expect(send).not.toHaveBeenCalled();
    });
});

describe('選んだ札をもう一度押して出す', () => {
    it('続けざまの2回目では出さず、間を置いて押すと出す', () => {
        const { ui, send } = setup();
        Object.assign(ui, { sel: null, targets: () => [0], allTargets: () => [0] });
        ui.tapHand('AS', { detail: 1 });
        ui.tapHand('AS', { detail: 2 });
        expect(send).not.toHaveBeenCalled();
        ui.selGuardUntil = 0;
        ui.tapHand('AS', { detail: 1 });
        expect(send).toHaveBeenCalledWith({ type: 'play', from: 'hand', card: 'AS', slot: null, to: 0 });
    });
});
