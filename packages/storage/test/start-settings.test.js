import { afterEach, describe, expect, it } from 'vitest';
import { saveStartSettings, loadStartSettings } from '../src/safe-storage.js';

const fake = () => {
    const map = new Map();
    return {
        map,
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        removeItem: (key) => { map.delete(key); }
    };
};

afterEach(() => { delete globalThis.localStorage; });

describe('始めた設定の控え', () => {
    it('書いた設定を、複製として読める', () => {
        globalThis.localStorage = fake();
        const settings = { count: 3, level: 'hard' };
        expect(saveStartSettings('x.settings.start', settings)).toBe(true);
        settings.level = 'easy';
        expect(loadStartSettings('x.settings.start')).toEqual({ count: 3, level: 'hard' });
    });

    it('ない・壊れている・形が違う・使えないときは null', () => {
        globalThis.localStorage = fake();
        expect(loadStartSettings('k')).toBeNull();
        for (const raw of ['{', '1', '[1]', 'null', '"a"']) {
            globalThis.localStorage.map.set('k', raw);
            expect(loadStartSettings('k')).toBeNull();
        }
        delete globalThis.localStorage;
        expect(loadStartSettings('k')).toBeNull();
        expect(saveStartSettings('k', { a: 1 })).toBe(false);
    });

    it('書けなければ、古い控えを残さない', () => {
        globalThis.localStorage = fake();
        saveStartSettings('k', { a: 1 });
        globalThis.localStorage.setItem = () => { throw new Error('full'); };
        expect(saveStartSettings('k', { a: 2 })).toBe(false);
        expect(loadStartSettings('k')).toBeNull();
    });
});
