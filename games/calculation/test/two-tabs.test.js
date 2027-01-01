// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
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
    const open = () => Object.assign(Object.create(UI.prototype), { stats: normalizeStats(load('stats')) }, {});
    const act = (ui, seed) => {
        localStorage.setItem('calculation.save', JSON.stringify({ seed, commands: [], moved: true }));
        ui.abandonFreeSave();
    };

    it('あとから記録したタブが、もう一方の1局を消さない', () => {
        const first = open();
        const second = open();
        act(first, 1);
        act(second, 2);
        act(first, 3);
        expect(JSON.parse(localStorage.getItem('calculation.stats')).free.played).toBe(3);
    });

    it('書けない端末では、画面の成績に足していく', () => {
        const ui = open();
        const write = globalThis.localStorage.setItem;
        globalThis.localStorage.setItem = (key, value) => { if (!key.endsWith('.stats')) write(key, value); };
        act(ui, 1);
        act(ui, 2);
        expect(ui.stats.free.played).toBe(2);
    });
});
