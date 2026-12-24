import { describe, it, expect, beforeEach } from 'vitest';
import { loadMyRules, addMyRules, removeMyRules, MY_RULES_KEY, MY_RULES_MAX } from '../public/js/my-rules.js';
import { PRESETS, normalizeRules } from '../public/js/game.js';

const store = new Map();
beforeEach(() => {
    store.clear();
    globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
    };
});

describe('自分のルールの組', () => {
    it('保存して読み戻せる。同じ名前は上書き', () => {
        addMyRules('うち', PRESETS.full.rules);
        addMyRules('うち', PRESETS.beginner.rules);
        expect(loadMyRules()).toEqual([{ name: 'うち', rules: PRESETS.beginner.rules }]);
    });

    it('5つまで。名前は12文字まで。空の名前は保存しない', () => {
        for (let i = 0; i < MY_RULES_MAX; i++) addMyRules(`組${i}`, {});
        expect(addMyRules('6つめ', {}).error).toBeTruthy();
        expect(addMyRules('   ', {}).error).toBeTruthy();
        removeMyRules('組0');
        expect(addMyRules('あ'.repeat(20), {}).list.at(-1).name).toBe('あ'.repeat(12));
    });

    it('壊れた保存は空や今の既定として読む', () => {
        store.set(MY_RULES_KEY, '{');
        expect(loadMyRules()).toEqual([]);
        store.set(MY_RULES_KEY, JSON.stringify([null, { name: 3 }, { name: 'a' }]));
        expect(loadMyRules()).toEqual([{ name: 'a', rules: normalizeRules() }]);
    });
});
