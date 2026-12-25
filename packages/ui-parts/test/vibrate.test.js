// 振動：保存の名前を受け取ること、今までの保存の値を読むこと、ボタンの置き場所
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let part;
let store;
let calls;

// 右上の道具の枠。nested なら、サウンドのボタンは直接の子ではない
const fakeDocument = (nested) => {
    const added = [];
    const element = () => ({ setAttribute: () => {}, addEventListener: () => {}, querySelector: () => ({ style: {} }) });
    const tools = {
        querySelector: () => sound,
        insertBefore: (node, before) => {
            if (before && before.parentNode !== tools) throw new Error('子ではない');
            added.push(before);
        }
    };
    const sound = { parentNode: nested ? {} : tools };
    return { added, sound, createElement: element, querySelector: (s) => (s.includes('title-tools') ? tools : null) };
};

beforeEach(async () => {
    vi.resetModules();
    store = new Map();
    calls = [];
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
    vi.stubGlobal('navigator', { vibrate: (pattern) => calls.push(pattern) });
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    part = await import('../src/vibrate.js');
});
afterEach(() => vi.unstubAllGlobals());

describe('振動の部品', () => {
    it('今までの保存の値を読み、同じ名前で保存する', () => {
        store.set('snake.vibrate', 'off');
        part.initVibrate('snake.vibrate');
        part.vibrate(part.MISS);
        expect(calls).toEqual([]);
        part.setVibrate(true);
        part.vibrate(part.HIT);
        expect(store.get('snake.vibrate')).toBe('on');
        expect(calls).toEqual([part.HIT]);
    });

    it('ボタンはサウンドのボタンの前に置く', () => {
        const document = fakeDocument(false);
        vi.stubGlobal('document', document);
        part.initVibrate('snake.vibrate');
        expect(document.added).toEqual([document.sound]);
    });

    it('サウンドのボタンが直接の子でなくても、例外にしない', () => {
        const document = fakeDocument(true);
        vi.stubGlobal('document', document);
        part.initVibrate('snake.vibrate');
        expect(document.added).toEqual([null]);
    });
});
