import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { guardStart, hasProgress } from '../src/safe-storage.js';

const players = [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }];
const played = { players, commands: [{ playerId: 1, command: {} }, { playerId: 0, command: {} }] };

// 使う所だけの偽のボタンと document
function fakeButton() {
    const outside = new Set();
    let onClick = null;
    const button = {
        nodes: ['ゲーム開始'],
        get childNodes() { return this.nodes; },
        get textContent() { return this.nodes.join(''); },
        set textContent(text) { this.nodes = [text]; },
        replaceChildren(...nodes) { this.nodes = nodes; },
        contains: (target) => target === button,
        addEventListener: (type, handler) => { onClick = handler; },
        ownerDocument: { addEventListener: (type, handler) => outside.add(handler), removeEventListener: (type, handler) => outside.delete(handler) }
    };
    return { button, press: (detail = 1) => onClick({ detail, target: button }), pressOutside: () => [...outside].forEach(handler => handler({ target: null })) };
}

describe('遊びかけがあるときの開始', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('人が動かした保存だけを、遊びかけとみなす', () => {
        expect(hasProgress(null)).toBe(false);
        expect(hasProgress({ players, commands: [] })).toBe(false);
        expect(hasProgress({ players, commands: [{ playerId: 1, command: {} }] })).toBe(false);
        expect(hasProgress({ players, commands: [{ seat: 0, command: {} }] })).toBe(true);
        expect(hasProgress(played)).toBe(true);
    });

    it('遊びかけがなければ、1回で始める', () => {
        const run = vi.fn();
        const { button, press } = fakeButton();
        guardStart(button, () => null, run);
        press();
        expect(run).toHaveBeenCalledTimes(1);
        expect(button.textContent).toBe('ゲーム開始');
    });

    it('遊びかけがあれば2回押す。続けざまの2回目は無視し、キーボードは待たせない', () => {
        const run = vi.fn();
        const { button, press } = fakeButton();
        guardStart(button, () => played, run);
        press();
        expect(button.textContent).toBe('やめて新しく？');
        press();
        expect(run).not.toHaveBeenCalled();
        vi.advanceTimersByTime(500);
        press();
        expect(run).toHaveBeenCalledTimes(1);
        expect(button.textContent).toBe('ゲーム開始');
        press(0);
        press(0);
        expect(run).toHaveBeenCalledTimes(2);
    });

    it('4秒たつか、ほかの所を押すと元に戻る', () => {
        const run = vi.fn();
        const { button, press, pressOutside } = fakeButton();
        guardStart(button, () => played, run);
        press();
        vi.advanceTimersByTime(4000);
        expect(button.textContent).toBe('ゲーム開始');
        press();
        pressOutside();
        expect(button.textContent).toBe('ゲーム開始');
        press();
        expect(run).not.toHaveBeenCalled();
    });
});
