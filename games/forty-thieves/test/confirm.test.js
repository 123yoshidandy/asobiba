// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame } from '../public/js/game.js';

const button = () => ({ innerHTML: '元', set textContent(value) { this.innerHTML = value; } });
const open = () => Object.assign(Object.create(UI.prototype), { armed: null });
const stuckEls = () => ({ stuckBar: { hidden: true }, stuckText: {}, stuckUndo: {}, stuckNew: {} });

beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

describe('2回押しの確かめ', () => {
    it('1回目は文を変えるだけ。続けざまの2回目は無視し、キーボードは通す', () => {
        const ui = open();
        const target = button();
        const run = vi.fn();
        ui.confirmTwice(target, { detail: 1 }, true, 'やめて新しく？', run);
        ui.confirmTwice(target, { detail: 1 }, true, 'やめて新しく？', run);
        expect(run).not.toHaveBeenCalled();
        expect(target.innerHTML).toBe('やめて新しく？');
        ui.confirmTwice(target, { detail: 0 }, true, 'やめて新しく？', run);
        expect(run).toHaveBeenCalledTimes(1);
        expect(target.innerHTML).toBe('元');
    });
});

describe('配置を選んでいる間にやめる', () => {
    it('途中の対局は残る', async () => {
        const ui = open();
        const abandon = vi.fn();
        Object.assign(ui, {
            settings: { solvable: true }, abandonFreeSave: abandon, pickSeed: async () => null,
            closeDialogs() {}, persist() {}, stopTimer() {}, hideCards() {}, showGame() {}
        });
        await ui.startFree();
        expect(abandon).not.toHaveBeenCalled();
    });
});

describe('手詰まりの帯', () => {
    it('山札が空で、どの手もなければ出し、手があれば出さない', () => {
        vi.useFakeTimers();
        const ui = open();
        const game = createGame({ seed: 1 });
        Object.assign(ui, { els: stuckEls(), session: { mode: 'free' }, game: { ...game, stock: [], waste: [], tableau: game.tableau.map(() => []), found: game.found.map(() => []) } });
        ui.syncStuck();
        vi.runAllTimers();
        expect(ui.els.stuckBar.hidden).toBe(false);
        expect(ui.els.stuckText.textContent).toBe('動かせる手がありません');
        ui.game = game;
        ui.syncStuck();
        expect(ui.els.stuckBar.hidden).toBe(true);
        vi.useRealTimers();
    });
});
