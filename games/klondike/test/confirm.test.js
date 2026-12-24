// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

const button = () => ({ innerHTML: '元', set textContent(value) { this.innerHTML = value; } });
const open = () => Object.assign(Object.create(UI.prototype), { armed: null });

beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});
afterEach(() => vi.unstubAllGlobals());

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

    it('確かめが要らないときは、すぐ実行する', () => {
        const run = vi.fn();
        open().confirmTwice(button(), { detail: 1 }, false, 'やめて新しく？', run);
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('手を動かした対局だけを、途中の対局に数える', () => {
        const ui = open();
        const of = raw => Object.assign(ui, { freeSave: () => raw }).hasUnfinished();
        expect(of(null)).toBe(false);
        expect(of({ commands: [] })).toBe(false);
        expect(of({ commands: [{}] })).toBe(true);
        expect(of({ commands: [], moved: true })).toBe(true);
    });
});

describe('配置を選んでいる間にやめる', () => {
    it('途中の対局は残る', async () => {
        const ui = open();
        const abandon = vi.fn();
        Object.assign(ui, {
            settings: { draw: 1, solvable: true }, abandonFreeSave: abandon, pickSeed: async () => null,
            closeDialogs() {}, persist() {}, stopTimer() {}, hideCards() {}, showGame() {}
        });
        await ui.startFree();
        expect(abandon).not.toHaveBeenCalled();
    });
});

describe('結果の窓の主ボタン', () => {
    const make = (resultDaily, unfinished) => {
        const calls = [];
        const ui = Object.assign(open(), {
            resultDaily, hasUnfinished: () => unfinished, startFree: () => calls.push('new'), resumeFree: () => calls.push('resume'),
            closeDialogs() {}, stopTimer() {}, hideCards() {}
        });
        ui.playAgain();
        return calls;
    };

    it('今日の問題のあとで途中の対局があれば、捨てずに続きへ戻る', () => {
        expect(make(true, true)).toEqual(['resume']);
        expect(make(true, false)).toEqual(['new']);
        expect(make(false, false)).toEqual(['new']);
    });
});

describe('窓を開いている間の時間', () => {
    const make = online => {
        const dialog = { open: false };
        vi.stubGlobal('document', { hidden: false, querySelector: () => (dialog.open ? {} : null) });
        const ui = Object.assign(open(), {
            session: { elapsed: 0, online }, game: { won: false, commands: [{}] }, els: { game: { hidden: false } },
            timerSince: performance.now(), paused: false, persist() {}
        });
        const toggle = value => {
            dialog.open = value;
            ui.syncPause();
        };
        return { ui, toggle };
    };

    it('開くと止め、閉じると進める', () => {
        const { ui, toggle } = make(false);
        toggle(true);
        toggle(true);
        expect(ui.timerSince).toBeNull();
        toggle(false);
        expect(ui.timerSince).not.toBeNull();
    });

    it('止まっていた時間は、閉じても動かさない', () => {
        const { ui, toggle } = make(false);
        ui.timerSince = null;
        toggle(true);
        toggle(false);
        expect(ui.timerSince).toBeNull();
    });

    it('ホームへ戻ったあとは動かさない', () => {
        const { ui, toggle } = make(false);
        toggle(true);
        ui.els.game.hidden = true;
        toggle(false);
        expect(ui.timerSince).toBeNull();
    });

    it('オンラインは止めない', () => {
        const { ui, toggle } = make(true);
        toggle(true);
        expect(ui.timerSince).not.toBeNull();
    });
});
