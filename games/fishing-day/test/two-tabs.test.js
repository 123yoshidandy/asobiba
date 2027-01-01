// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
import { FISH } from '../public/js/fish.js';
import { normalizeStats } from '../public/js/stats.js';
import { load } from '../public/js/storage.js';

describe('2つのタブの成績', () => {
    let store;
    beforeEach(() => {
        store = new Map();
        globalThis.localStorage = {
            getItem: key => store.get(key) ?? null,
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key)
        };
    });
    // ページを開いたところ（成績は、開いた時点の保存から読む）
    const open = () => Object.assign(Object.create(UI.prototype), { stats: normalizeStats(load('stats')), addLog() {}, say() {} });
    const catchFish = (ui, fish) => ui.onEvent({ type: 'catch', fish: { id: fish.id, size: 10, points: 1 } });

    it('あとから釣ったタブが、もう一方の釣った魚を消さない', () => {
        const first = open();
        const second = open();
        catchFish(first, FISH[0]);
        catchFish(second, FISH[1]);
        const saved = JSON.stringify(load('stats'));
        store.clear();
        const alone = open();
        catchFish(alone, FISH[0]);
        catchFish(alone, FISH[1]);
        expect(saved).toBe(JSON.stringify(load('stats')));
    });
});
