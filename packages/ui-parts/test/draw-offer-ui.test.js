// 引き分けの申し出と投了の画面側：ボタンの出し方と、状態の文
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindDrawOffer, drawStatus, paintDrawOffer } from '../src/draw-offer-ui.js';

const elements = () => {
    const map = new Map();
    const element = (selector) => {
        if (!map.has(selector)) {
            const listeners = {};
            map.set(selector, { listeners, addEventListener: (name, fn) => { listeners[name] = fn; }, close() { this.open = false; }, showModal() { this.open = true; } });
        }
        return map.get(selector);
    };
    vi.stubGlobal('document', { querySelector: element });
    return element;
};
const uiOf = (view, extra = {}) => ({ view, controller: { send: vi.fn(() => true) }, hotseat: () => false, nameOf: (seat) => ['A', 'B'][seat], toast: vi.fn(), ...extra });

afterEach(() => vi.unstubAllGlobals());

describe('引き分けの画面', () => {
    it('出せないときは理由を知らせ、送らない', () => {
        const element = elements();
        const view = { over: false, you: 0, offerWait: 3 };
        const ui = uiOf(view);
        bindDrawOffer(ui);
        paintDrawOffer(ui, view);
        element('#offer-draw').listeners.click();
        expect(ui.toast).toHaveBeenCalledWith('断られたので、あと3手指すまで提案できません');
        expect(ui.controller.send).not.toHaveBeenCalled();
    });

    it('答える席の人にだけ窓を出し、状態の文を変える', () => {
        const element = elements();
        const view = { over: false, you: 1, drawOffer: 0, players: [{}, {}] };
        const ui = uiOf(view);
        paintDrawOffer(ui, view);
        expect(element('#draw-offer').open).toBe(true);
        expect(drawStatus(ui, view)).toBe('Aが引き分けを提案しています');
        expect(drawStatus(ui, { ...view, you: 0 })).toBe('引き分けの返事を待っています');
    });
});
