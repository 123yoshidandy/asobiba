// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import UI, { readSwipe } from '../public/js/ui.js';

describe('レーンをはじく', () => {
    it('上へ速くはじくと投げる', () => {
        const read = readSwipe(0, 200, 200);
        expect(read.throws).toBe(true);
        expect(read.power).toBeCloseTo((1 - 0.35) / 1.6, 9);
        expect(read.angle).toBeCloseTo(0, 9);
    });

    it('ゆっくり・横向きの動きでは投げない', () => {
        expect(readSwipe(0, 100, 600)).toEqual({ throws: false });
        expect(readSwipe(120, 80, 100)).toEqual({ throws: false });
        expect(readSwipe(80, 0, 100)).toEqual({ throws: false });
    });

    it('触れただけのときは、何もしない', () => {
        expect(readSwipe(3, 5, 80)).toBeNull();
    });
});

describe('「投げる」をキーボードで押す', () => {
    let listeners;
    let ui;
    const key = (type, name, repeat = false) => listeners[type]({ key: name, repeat, preventDefault() {} });

    beforeEach(() => {
        listeners = {};
        const element = () => ({ addEventListener() {}, classList: { add() {}, remove() {} }, style: {}, setAttribute() {} });
        const button = { ...element(), addEventListener: (type, listener) => { listeners[type] = listener; } };
        const found = { throw: button };
        document.getElementById = id => (found[id] ??= element());
        ui = Object.create(UI.prototype);
        Object.defineProperty(ui, 'canThrow', { value: true });
        Object.assign(ui, { canvas: element(), holding: null, lastPower: 0.5, invalidate() {}, toast: vi.fn(), throwBall: vi.fn() });
        ui.bindControls();
    });

    it('押し続けて、はなすと投げる。キーの繰り返しは数えない', () => {
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        key('keydown', 'Enter');
        now.mockReturnValue(1800);
        key('keydown', 'Enter', true);
        key('keyup', 'Enter');
        expect(ui.throwBall).toHaveBeenCalledTimes(1);
        expect(ui.throwBall).toHaveBeenCalledWith(0.5);
        now.mockRestore();
    });

    it('フォーカスが外れたら取り消す', () => {
        key('keydown', ' ');
        listeners.blur();
        key('keyup', ' ');
        expect(ui.holding).toBeNull();
        expect(ui.throwBall).not.toHaveBeenCalled();
    });
});

describe('ひとりのベスト', () => {
    const play = (best, total) => {
        const store = new Map(best ? [['bowling.best', String(best)]] : []);
        globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
        const ui = Object.assign(Object.create(UI.prototype), {
            newBest: false, recordedSeed: 1, controller: { game: { players: [{}], options: { seed: 1 } } }
        });
        const view = { players: [{ total }] };
        ui.recordLocalResult(view);
        ui.recordLocalResult(view); // 2回呼んでも、覚えた内容は変わらない
        return ui.newBest;
    };

    it('上回ったときと、はじめての記録は更新。同点と下回ったときは、更新にしない', () => {
        expect(play(0, 90)).toBe(true);
        expect(play(80, 90)).toBe(true);
        expect(play(90, 90)).toBe(false);
        expect(play(100, 90)).toBe(false);
    });
});
