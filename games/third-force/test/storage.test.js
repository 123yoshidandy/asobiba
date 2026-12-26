import { describe, it, expect, beforeEach } from 'vitest';
import { KEYS, store, migrateSave, loadResume, draftRecord, draftOrigin } from '../public/js/storage.js';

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

describe('下書きの「どこから」', () => {
    const isStage = (id) => ['wave', 'edge'].includes(id);
    const isLevel = (id) => ['random', 'sample'].includes(id);
    const origin = (save) => draftOrigin(save, isStage, isLevel);
    const none = { stage: null, bind: false, league: false, level: null };

    it('勝ち抜き・しばり・総当たり・対 CPU を書いて、同じように読む', () => {
        const base = { id: null, draft: { name: '下書き' } };
        expect(origin(draftRecord({ ...base, stage: 'edge' }))).toEqual({ ...none, stage: 'edge' });
        expect(origin(draftRecord({ ...base, stage: 'edge', bind: true }))).toEqual({ ...none, stage: 'edge', bind: true });
        expect(origin(draftRecord({ ...base, league: true }))).toEqual({ ...none, league: true });
        expect(origin(draftRecord({ ...base, level: 'random' }))).toEqual({ ...none, level: 'random' });
        // 通信簿から直しに来たときは、戻る先も残す
        expect(origin(draftRecord({ ...base, stage: 'edge', card: true }))).toEqual({ ...none, stage: 'edge', card: true });
        // 挑戦状から直しに来たときは、相手と受け取った画面を残す
        expect(origin(draftRecord({ ...base, share: 'abc', back: 'tactics' }))).toEqual({ ...none, share: 'abc', back: 'tactics' });
        // 共有された戦術を見ているだけの下書きは、その印を残す
        expect(origin(draftRecord({ ...base, seen: true }))).toEqual({ ...none, seen: true });
        expect(draftRecord(base)).toEqual({ kind: 'edit', ...base });
    });

    it('前の下書きや、いなくなった id は、戦術の一覧から来たことにする', () => {
        expect(origin(edit)).toEqual(none);
        expect(origin({ ...edit, stage: 'gone', bind: true, level: 'gone' })).toEqual(none);
    });
});
