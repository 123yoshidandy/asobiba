// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

describe('ほかの子が進んでいる間の操作', () => {
    const open = () => {
        const sent = [];
        const view = { phase: 'play', you: 0, round: 1, legal: { hit: true, stand: true }, players: [{ cards: ['2S', '3H'] }] };
        const ui = Object.assign(Object.create(UI.prototype), {
            view, queue: [], timer: 1, stepping: false, current: { type: 'hit', seat: 2 },
            renderActions: () => {},
            controller: {
                send: command => {
                    sent.push(command);
                    ui.view = { ...ui.view, legal: { hit: false, stand: false } };
                }
            }
        });
        return { ui, sent };
    };

    it('ほかの席の「もう1枚」「勝負」の再生中は選べて、選んだあとはもう送れない', () => {
        const { ui, sent } = open();
        expect(ui.canUse()).toBe(true);
        ui.act('stand');
        expect(ui.canUse()).toBe(false);
        expect(sent).toEqual([{ type: 'stand' }]);
    });

    it('配りや自分の操作を見せている間と、それが後ろに残っている間は選べない', () => {
        const { ui } = open();
        ui.current = { type: 'deal' };
        expect(ui.canUse()).toBe(false);
        ui.current = { type: 'stand', seat: 0 };
        expect(ui.canUse()).toBe(false);
        ui.current = { type: 'stand', seat: 1 };
        ui.queue = [{ type: 'parentTurn', seat: 0 }];
        expect(ui.canUse()).toBe(false);
    });

    it('ヒントの場面は、ほかの子の操作では変わらず、自分の札が増えると変わる', () => {
        const { ui } = open();
        const key = ui.hintKey();
        ui.view = { ...ui.view, moves: 9 };
        expect(ui.hintKey()).toBe(key);
        ui.view = { ...ui.view, players: [{ cards: ['2S', '3H', '4D'] }] };
        expect(ui.hintKey()).not.toBe(key);
    });
});
