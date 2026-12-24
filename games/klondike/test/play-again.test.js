// 自由に遊んだ対局の「もう一度」は、始めたときの設定で配る
// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';

beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

const open = () => Object.assign(Object.create(UI.prototype), {
    resultDaily: false, abandonFreeSave() {}, pickSeed: async () => null,
    closeDialogs() {}, persist() {}, stopTimer() {}, hideCards() {}, showGame() {}
});

describe('もう一度', () => {
    it('タイトルで選び直しても、始めたときのめくる枚数で配り、選びは変えない', async () => {
        const ui = open();
        ui.settings = { draw: 3, solvable: false };
        await ui.startFree();
        const chosen = { draw: 1, solvable: true };
        const used = [];
        ui.settings = chosen;
        ui.pickSeed = async (seed, draw, solvable) => { used.push({ draw, solvable }); return null; };
        await ui.playAgain();
        expect(used).toEqual([{ draw: 3, solvable: false }]);
        expect(ui.settings).toBe(chosen);
        expect(chosen).toEqual({ draw: 1, solvable: true });
    });
});
