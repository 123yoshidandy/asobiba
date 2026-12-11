import { describe, it, expect, beforeEach } from 'vitest';
import LocalGameController, { loadSavedGame, clearSavedGame } from '../public/js/game-controller.js';

// localStorage の代わり
const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
};

const players = [{ name: 'あなた' }, { name: 'CPU 1', isCPU: true }, { name: 'CPU 2', isCPU: true }];
const options = {};

// 「続きから」：保存を読んで作り直す。再現できない保存は、作り直しで例外になる（ui.js はそれを受けて保存を捨て、タイトルに戻る）
describe('「続きから」の読み込み', () => {
    beforeEach(() => store.clear());

    it('保存した記録から、コントローラーを作り直せる', () => {
        const first = new LocalGameController({ players, options });
        first.stop?.();
        const saved = loadSavedGame();
        expect(saved).not.toBeNull();
        const again = new LocalGameController(saved);
        again.stop?.();
    });

    it('再現できない記録は、作り直しで例外になり、clearSavedGame で消せる', () => {
        const first = new LocalGameController({ players, options });
        first.stop?.();
        const saved = loadSavedGame();
        const broken = { ...saved, commands: [{ type: '__再現できない操作__' }] };
        expect(() => new LocalGameController(broken)).toThrow(/再現できませんでした/);
        clearSavedGame();
        expect(loadSavedGame()).toBeNull();
    });
});
