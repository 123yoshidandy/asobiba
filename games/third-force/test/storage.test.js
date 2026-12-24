import { describe, it, expect, beforeEach } from 'vitest';
import { KEYS, store, migrateSave, loadResume } from '../public/js/storage.js';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};

const edit = { kind: 'edit', id: null, draft: { name: '下書き' } };
const battle = { kind: 'battle', tick: 10 };

describe('続きからの保存', () => {
    beforeEach(() => data.clear());

    it('前の版の下書きは、下書きの保存先へ移して読める', () => {
        store.save(KEYS.save, edit);
        migrateSave();
        expect(store.load(KEYS.save)).toBeNull();
        expect(store.load(KEYS.draft)).toEqual(edit);
        expect(loadResume()).toEqual(edit);
    });

    it('前の版の対戦の続きは、そのまま読める', () => {
        store.save(KEYS.save, battle);
        expect(loadResume()).toEqual(battle);
    });

    it('対戦の続きと下書きが両方あれば、対戦を先にする', () => {
        store.save(KEYS.save, battle);
        store.save(KEYS.draft, edit);
        expect(loadResume()).toEqual(battle);
        expect(store.load(KEYS.draft)).toEqual(edit);
    });
});

describe('保存がいっぱいのとき', () => {
    it('対戦の続きは消し、戦術と下書きは残す', () => {
        data.clear();
        store.save(KEYS.save, battle);
        store.save(KEYS.draft, edit);
        const setItem = globalThis.localStorage.setItem;
        globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
        try {
            store.saveResume(KEYS.save, { ...battle, tick: 20 });
            store.save(KEYS.draft, { ...edit, id: 't1' });
        } finally {
            globalThis.localStorage.setItem = setItem;
        }
        expect(store.load(KEYS.save)).toBeNull();
        expect(store.load(KEYS.draft)).toEqual(edit);
    });
});
