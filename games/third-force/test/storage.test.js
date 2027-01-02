import { describe, it, expect, beforeEach } from 'vitest';
import { KEYS, store, migrateSave, loadResume, draftRecord, draftOrigin, createRulesetStore, saveSettingsChanges, loadRulesets, MAX_SAVED } from '../public/js/storage.js';
import { emptyTactic } from '../public/js/rules.js';
import { recordStage, loadProgress, STAGES } from '../public/js/stages.js';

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

describe('2つの窓で開いているとき', () => {
    const t = (name) => emptyTactic(name);
    const names = () => loadRulesets().map((r) => r.tactic.name);
    // 窓ごとの入れ物。保存先（localStorage）は共有する
    const two = () => {
        data.clear();
        createRulesetStore().add(t('元'), 'x');
        const a = createRulesetStore();
        const b = createRulesetStore();
        a.read();
        b.read();
        return [a, b];
    };

    it('片方で足した戦術は、もう片方の保存で消えない', () => {
        const [a, b] = two();
        b.add(t('B'), 'b');
        a.add(t('A'), 'a');
        a.put('x', t('元の直し'), t('元'));
        expect(names()).toEqual(['元の直し', 'B', 'A']);
    });

    it('片方で消した戦術は、もう片方の保存で戻らない', () => {
        const [a, b] = two();
        b.remove('x');
        a.add(t('A'), 'a');
        expect(names()).toEqual(['A']);
    });

    it('同じ戦術を両方で直したら、あとの側を残し、先の側は別の名前で残す', () => {
        const [a, b] = two();
        b.put('x', t('Bの直し'), t('元'));
        a.put('x', t('Aの直し'), t('元'));
        expect(names()).toEqual(['Aの直し', 'Bの直し（別）']);
    });

    it('ほかの窓で上限まで入っていたら、足さない', () => {
        const [a, b] = two();
        for (let i = 1; i < MAX_SAVED; i++) b.add(t(`B${i}`));
        expect(a.add(t('A')).status).toBe('full');
        expect(names()).toHaveLength(MAX_SAVED);
        expect(names()).not.toContain('A');
    });

    it('書けなかったら知らせて、次に書けたときに一緒に書く', () => {
        const [a, b] = two();
        const setItem = globalThis.localStorage.setItem;
        globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
        let result;
        try {
            result = a.add(t('A'), 'a');
        } finally {
            globalThis.localStorage.setItem = setItem;
        }
        expect(result.status).toBe('failed');
        expect(a.hasUnsaved()).toBe(true);
        expect(a.read().map((r) => r.id)).toEqual(['x', 'a']);
        b.add(t('B'), 'b');
        a.add(t('A2'), 'a2');
        expect(names()).toEqual(['元', 'B', 'A', 'A2']);
        expect(a.hasUnsaved()).toBe(false);
    });

    it('設定は、変えた項目だけを書く', () => {
        data.clear();
        const first = { tactic: 'b:sample', level: 'random' };
        const a = { ...first };
        const b = { ...first };
        saveSettingsChanges(Object.assign(b, { level: 'sample' }), first);
        saveSettingsChanges(Object.assign(a, { tactic: 't1' }), first);
        expect(store.load(KEYS.settings)).toEqual({ level: 'sample', tactic: 't1' });
    });

    it('勝ち抜きの進みは、ほかの窓で進めた分を消さない', () => {
        data.clear();
        const [first, second] = STAGES;
        recordStage({}, first.id, 3); // 別の窓
        recordStage({}, second.id, 1);
        expect(loadProgress()).toEqual({ [first.id]: 3, [second.id]: 1 });
    });
});

describe('読めない戦術', () => {
    it('別の戦術を保存しても、端末から消さない', () => {
        data.clear();
        const unknown = { id: 'old', tactic: { name: '読めない形' } };
        data.set(KEYS.rulesets, JSON.stringify([unknown]));
        createRulesetStore().add(emptyTactic(), 'new');
        expect(JSON.parse(data.get(KEYS.rulesets))).toContainEqual(unknown);
        expect(loadRulesets().map((r) => r.id)).toEqual(['new']);
    });
});
