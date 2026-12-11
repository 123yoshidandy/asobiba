import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSaveSlot, hasReplayShape, loadJson, loadText, removeItem, saveJson, saveText } from '../src/safe-storage.js';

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

describe('createSaveSlot', () => {
    const good = { players: [{ name: 'a' }], options: { seed: 1 }, commands: [{ t: 1 }] };
    const fakeGame = (over = false) => ({ isOver: () => over, persist: () => ({ ...good }) });
    let map;
    beforeEach(() => { map = installStorage(); });

    it('保存がなければ null', () => {
        expect(createSaveSlot('k').load()).toBeNull();
    });

    it('形が合っていれば、そのまま返す（replay なし）', () => {
        map.set('k', JSON.stringify(good));
        expect(createSaveSlot('k').load()).toEqual(good);
    });

    it('形が合わない保存は null で、消さない', () => {
        for (const bad of [{ players: [], options: {} }, { options: {}, commands: [] }, { players: [1], commands: [] }, 5, null]) {
            map.set('k', JSON.stringify(bad));
            expect(createSaveSlot('k').load()).toBeNull();
            expect(map.has('k')).toBe(true);
        }
        expect(hasReplayShape(good)).toBe(true);
    });

    it('validate を渡せる。validate が例外を投げても null', () => {
        map.set('k', JSON.stringify(good));
        expect(createSaveSlot('k', { validate: (s) => s.players.length === 2 }).load()).toBeNull();
        expect(createSaveSlot('k', { validate: () => { throw new Error('x'); } }).load()).toBeNull();
    });

    it('replay できれば、保存を返す（replay には保存を渡す）', () => {
        map.set('k', JSON.stringify(good));
        const seen = [];
        expect(createSaveSlot('k', { replay: (s) => seen.push(s) }).load()).toEqual(good);
        expect(seen).toEqual([good]);
        expect(map.has('k')).toBe(true);
    });

    it('replay できなければ、保存を消して null', () => {
        map.set('k', JSON.stringify(good));
        const slot = createSaveSlot('k', { replay: () => { throw new Error('再生できない'); } });
        expect(slot.load()).toBeNull();
        expect(map.has('k')).toBe(false);
    });

    it('壊れた JSON は null', () => {
        map.set('k', '{こわれた');
        expect(createSaveSlot('k', { replay: () => {} }).load()).toBeNull();
    });

    it('保存が使えない環境でも、load・save・clear は落ちない', () => {
        installStorage(['get', 'set', 'remove']);
        const slot = createSaveSlot('k', { replay: () => {} });
        expect(slot.load()).toBeNull();
        expect(() => slot.save(fakeGame())).not.toThrow();
        expect(() => slot.clear()).not.toThrow();
        delete globalThis.localStorage;
        expect(slot.load()).toBeNull();
        expect(() => slot.save(fakeGame())).not.toThrow();
    });

    it('save：途中なら persist に extra を足して書く', () => {
        createSaveSlot('k').save(fakeGame(), { level: 'hard' });
        expect(JSON.parse(map.get('k'))).toEqual({ ...good, level: 'hard' });
    });

    it('save：決着したら消す', () => {
        map.set('k', JSON.stringify(good));
        createSaveSlot('k').save(fakeGame(true));
        expect(map.has('k')).toBe(false);
    });

    it('save：isOver がプロパティのゲームにも合う。isOver・persist は差し替えられる', () => {
        createSaveSlot('k').save({ isOver: false, persist: () => good });
        expect(map.has('k')).toBe(true);
        createSaveSlot('k').save({ isOver: true, persist: () => good });
        expect(map.has('k')).toBe(false);
        const slot = createSaveSlot('k', { isOver: (g) => g.phase === 'end', persist: (g) => ({ commands: g.commands, players: [], options: {} }) });
        slot.save({ phase: 'play', commands: [1] });
        expect(JSON.parse(map.get('k')).commands).toEqual([1]);
        slot.save({ phase: 'end', commands: [1] });
        expect(map.has('k')).toBe(false);
    });

    it('save：persist が例外を投げても落ちない', () => {
        expect(() => createSaveSlot('k').save({ isOver: () => false, persist: () => { throw new Error('x'); } })).not.toThrow();
    });

    it('clear：保存を消す', () => {
        map.set('k', '1');
        createSaveSlot('k').clear();
        expect(map.has('k')).toBe(false);
    });

    it('save したものを load できる（往復）', () => {
        const slot = createSaveSlot('k', { replay: () => {} });
        slot.save(fakeGame());
        expect(slot.load()).toEqual(good);
    });
});
