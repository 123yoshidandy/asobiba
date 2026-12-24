// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame, foundationsFor, rankOf } from '../public/js/game.js';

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
    it('山札がなく、控えのどれも積めなければ出す', () => {
        vi.useFakeTimers();
        const ui = open();
        const game = createGame({ seed: 1 });
        Object.assign(ui, { els: stuckEls(), session: { mode: 'free' }, game: { ...game, stock: [] } });
        ui.syncStuck();
        vi.runAllTimers();
        expect(ui.els.stuckBar.hidden).toBe(false);
        ui.game = game;
        ui.syncStuck();
        expect(ui.els.stuckBar.hidden).toBe(true);
        vi.useRealTimers();
    });
});

describe('札を押す', () => {
    // 組札を作り替えて、置ける組札が want 個になる札を今の札にする
    const setup = want => {
        const game = createGame({ seed: 1 });
        // 土台だけの組札が次に要るのは 2・4・6・8。1枚目の組札を3枚にすると、4 を置ける組札が2つになる
        if (want === 2) game.foundations[0] = [0, 1, 2];
        const card = game.stock.find(c => foundationsFor(game, c).length === want && (want !== 2 || rankOf(c) === 3));
        game.stock.splice(game.stock.indexOf(card), 1);
        game.stock.push(card);
        const ui = open();
        Object.assign(ui, { game, selected: false, play: vi.fn(() => true), toast() {}, clearHint() {}, renderSelection() {}, shake: vi.fn() });
        return { ui, card };
    };

    it('置ける組札が1つなら、すぐ積む', () => {
        const { ui, card } = setup(1);
        ui.tapCard({ from: 's', card });
        expect(ui.play).toHaveBeenCalledWith({ type: 'move', from: 's', to: 'f' });
    });

    it('2つ以上なら選んで、押した組札へ積む', () => {
        const { ui, card } = setup(2);
        ui.tapCard({ from: 's', card });
        expect(ui.play).not.toHaveBeenCalled();
        expect(ui.selected).toBe('s');
        ui.tapFoundation('f1');
        expect(ui.play).toHaveBeenCalledWith({ type: 'move', from: 's', to: 'f1' });
    });

    it('今の札を選んでいる間は、控えの一番上を押しても、その控えへ置く', () => {
        const { ui } = setup(0);
        ui.game.waste[0] = [1];
        ui.selected = 's';
        ui.tapCard({ from: 'w0', card: 1 });
        expect(ui.play).toHaveBeenCalledWith({ type: 'move', from: 's', to: 'w0' });
    });
});
