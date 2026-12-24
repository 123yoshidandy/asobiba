// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';

const button = () => ({ innerHTML: '元', set textContent(value) { this.innerHTML = value; } });
const open = () => Object.assign(Object.create(UI.prototype), { armed: null, settledUntil: 0, session: null });
let store;

beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

describe('2回押しの確かめ', () => {
    it('1回目は文を変えるだけ。続けざまの2回目は無視し、キーボードは通す', () => {
        const ui = open();
        const target = button();
        const run = vi.fn();
        ui.confirmTwice(target, { detail: 1 }, true, 'やめて新しく？', run);
        ui.confirmTwice(target, { detail: 1 }, true, 'やめて新しく？', run);
        expect(run).not.toHaveBeenCalled();
        expect(target.innerHTML).toBe('やめて新しく？');
        ui.confirmTwice(target, { detail: 0 }, true, 'やめて新しく？', run);
        expect(run).toHaveBeenCalledTimes(1);
        expect(target.innerHTML).toBe('元');
    });

    it('確かめが要らないときは、すぐ実行する', () => {
        const run = vi.fn();
        open().confirmTwice(button(), { detail: 1 }, false, 'やめて新しく？', run);
        expect(run).toHaveBeenCalledTimes(1);
    });
});

describe('オンラインの対戦中', () => {
    it('1人用の新しいゲームに切り替えず、途中の対局も消さない', () => {
        const ui = Object.assign(open(), { session: { online: true }, abandonFreeSave: vi.fn(), closeDialogs: vi.fn() });
        ui.startFree();
        expect(ui.abandonFreeSave).not.toHaveBeenCalled();
        expect(ui.closeDialogs).not.toHaveBeenCalled();
    });
});

describe('引き換え・受け取りの直後', () => {
    it('指やマウスの押しは捨て、キーボードは通す', () => {
        const ui = Object.assign(open(), { settledUntil: performance.now() + 450 });
        const run = vi.fn();
        ui.pressAction({ detail: 1 }, run);
        expect(run).not.toHaveBeenCalled();
        ui.pressAction({ detail: 0 }, run);
        expect(run).toHaveBeenCalledTimes(1);
    });
});

describe('配った直後', () => {
    it('「配る」の二度押しで、何も残さず引き換えない', () => {
        const ui = Object.assign(open(), { game: { phase: 'ready', credits: 100 }, locked: false, settings: { bet: 5 }, play: () => ({ ok: true }), clearHint: vi.fn(), render: vi.fn() });
        ui.deal();
        const draw = vi.fn();
        ui.pressAction({ detail: 1 }, draw);
        expect(draw).not.toHaveBeenCalled();
    });
});
