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
    const open = () => Object.assign(Object.create(UI.prototype), { stats: normalizeStats(load('stats')) });
    const solve = (ui, stage) => {
        ui.outcome = null;
        ui.state = { level: 'normal', stage, strokes: [] };
        ui.record();
    };

    it('あとから解いたタブが、もう一方の解いた面を消さない', () => {
        const first = open();
        const second = open();
        solve(first, 1);
        solve(second, 2);
        const saved = JSON.stringify(load('stats'));
        store.clear();
        const alone = open();
        solve(alone, 1);
        solve(alone, 2);
        expect(saved).toBe(JSON.stringify(load('stats')));
    });
});
