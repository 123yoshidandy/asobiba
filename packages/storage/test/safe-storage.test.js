import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadJson, loadText, removeItem, saveJson, saveText } from '../src/safe-storage.js';

// localStorage の代わり（Map）。throwOn に挙げた操作は例外を投げる
function installStorage(throwOn = []) {
    const map = new Map();
    const guard = (op) => { if (throwOn.includes(op)) throw new DOMException('使えない', 'SecurityError'); };
    globalThis.localStorage = {
        getItem: (k) => { guard('get'); return map.has(k) ? map.get(k) : null; },
        setItem: (k, v) => { guard('set'); map.set(k, String(v)); },
        removeItem: (k) => { guard('remove'); map.delete(k); }
    };
    return map;
}

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
});

describe('loadJson', () => {
    let map;
    beforeEach(() => { map = installStorage(); });

    it('正しい JSON は読める', () => {
        map.set('k', '{"a":[1,2]}');
        expect(loadJson('k')).toEqual({ a: [1, 2] });
        map.set('k', '0');
        expect(loadJson('k', 'x')).toBe(0);
        map.set('k', 'null');
        expect(loadJson('k', 'x')).toBeNull(); // 保存された null は null のまま（fallback にならない）
    });

    it('キーがなければ fallback（既定は null）。fallback は同じ物をそのまま返す', () => {
        expect(loadJson('none')).toBeNull();
        const fb = {};
        expect(loadJson('none', fb)).toBe(fb);
    });

    it('壊れた JSON は fallback', () => {
        map.set('k', '{broken');
        expect(loadJson('k')).toBeNull();
        expect(loadJson('k', 5)).toBe(5);
        map.set('k', '');
        expect(loadJson('k', 5)).toBe(5);
    });

    it('localStorage が例外を投げても fallback', () => {
        installStorage(['get']);
        expect(loadJson('k', 'fb')).toBe('fb');
    });

    it('localStorage の参照だけで例外になる環境でも fallback', () => {
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new DOMException('拒否', 'SecurityError'); } });
        expect(loadJson('k', 'fb')).toBe('fb');
        expect(saveJson('k', 1)).toBe(false);
        expect(removeItem('k')).toBe(false);
    });

    it('localStorage が定義されていない（Node など）ときも fallback', () => {
        delete globalThis.localStorage;
        expect(loadJson('k', 'fb')).toBe('fb');
        expect(loadText('k', 'fb')).toBe('fb');
        expect(saveJson('k', 1)).toBe(false);
    });
});

describe('saveJson', () => {
    it('JSON にして書き、true を返す。読み戻せる', () => {
        const map = installStorage();
        expect(saveJson('k', { a: 1 })).toBe(true);
        expect(map.get('k')).toBe('{"a":1}');
        expect(loadJson('k')).toEqual({ a: 1 });
    });

    it('書けない（例外）ときは false で、例外を出さない', () => {
        installStorage(['set']);
        expect(saveJson('k', 1)).toBe(false);
    });

    it('JSON にできない値（循環）でも例外を出さず false', () => {
        installStorage();
        const a = {};
        a.self = a;
        expect(saveJson('k', a)).toBe(false);
    });

    it('undefined は、localStorage.setItem(k, JSON.stringify(undefined)) と同じく文字列 "undefined" が書かれる（従来の挙動のまま）', () => {
        const map = installStorage();
        saveJson('k', undefined);
        // JSON.stringify(undefined) は undefined。localStorage.setItem は String(undefined) = 'undefined' を書く（既存の挙動のまま）
        expect(map.get('k')).toBe('undefined');
        expect(loadJson('k', 'fb')).toBe('fb'); // 読み戻しは壊れた JSON 扱い
    });
});

describe('loadText / saveText', () => {
    it('文字列のまま読み書きし、キーがない・使えないときは fallback', () => {
        const map = installStorage();
        expect(loadText('k')).toBeNull();
        expect(saveText('k', 'on')).toBe(true);
        expect(map.get('k')).toBe('on');
        expect(loadText('k', 'x')).toBe('on');
        installStorage(['get', 'set']);
        expect(loadText('k', 'x')).toBe('x');
        expect(saveText('k', 'on')).toBe(false);
    });
});

describe('removeItem', () => {
    it('消せたら true（キーがなくても true）、使えなければ false', () => {
        const map = installStorage();
        map.set('k', '1');
        expect(removeItem('k')).toBe(true);
        expect(map.has('k')).toBe(false);
        expect(removeItem('k')).toBe(true);
        installStorage(['remove']);
        expect(removeItem('k')).toBe(false);
    });
});
