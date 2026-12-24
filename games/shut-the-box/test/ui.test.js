// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('伏せた直後の振るボタン', () => {
    it('450ms のあいだは押下を受けない。キーボードは通す', () => {
        const rolled = [];
        const ui = Object.assign(Object.create(UI.prototype), { shutAt: -Infinity, roll: dice => rolled.push(dice) });
        ui.shutAt = performance.now();
        ui.pressAction({ act: 'roll', dice: '2' }, 1);
        expect(rolled).toEqual([]);
        ui.pressAction({ act: 'roll', dice: '2' }, 0);
        vi.spyOn(performance, 'now').mockReturnValue(ui.shutAt + 500);
        ui.pressAction({ act: 'roll', dice: '1' }, 1);
        expect(rolled).toEqual([2, 1]);
        vi.restoreAllMocks();
    });
});

describe('自分の手番の終わりの文', () => {
    it('次の人が振ったあとも残し、ほかの人の文は残さない', () => {
        const last = seat => ({ seat, dice: [6, 6], open: [1, 2], score: 3, perfect: false });
        const box = { classList: { toggle: () => {} }, innerHTML: '' };
        const text = { innerHTML: '' };
        const original = document.querySelector;
        document.querySelector = selector => (selector === '#last' ? text : box);
        const render = seat => {
            const view = { you: 0, dice: [1, 2], total: 3, players: [{ name: 'あなた' }, { name: 'CPU1' }], lastTurn: last(seat) };
            Object.assign(Object.create(UI.prototype), { view }).renderDice();
            return text.innerHTML;
        };
        expect(render(0)).toContain('3点');
        expect(render(1)).toBe('');
        document.querySelector = original;
    });
});
