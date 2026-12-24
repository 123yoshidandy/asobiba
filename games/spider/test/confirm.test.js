// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';

let store;
beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});
afterEach(() => vi.unstubAllGlobals());

const open = (fields = {}) => {
    const called = [];
    const ui = Object.assign(Object.create(UI.prototype), { armed: null }, fields);
    for (const name of ['startFree', 'resumeFree', 'closeDialogs', 'stopTimer', 'hideCards']) ui[name] = () => called.push(name);
    return { ui, called };
};

describe('2回押しの確かめ', () => {
    it('1回目は実行せず、すぐの2回目も受け付けない。キーボードは待たせない', () => {
        const { ui } = open();
        const button = { innerHTML: '新しいゲーム', textContent: '' };
        const run = vi.fn();
        ui.confirmTwice(button, { detail: 1 }, true, 'やめて新しく？', run);
        expect(button.textContent).toBe('やめて新しく？');
        ui.confirmTwice(button, { detail: 1 }, true, 'やめて新しく？', run);
        expect(run).not.toHaveBeenCalled();
        ui.confirmTwice(button, { detail: 0 }, true, 'やめて新しく？', run);
        expect(run).toHaveBeenCalledTimes(1);
        expect(ui.armed).toBe(null);
    });

    it('確かめが要らないときは、1回で実行する', () => {
        const { ui } = open();
        const run = vi.fn();
        ui.confirmTwice({ innerHTML: '' }, { detail: 1 }, false, 'やめて新しく？', run);
        expect(run).toHaveBeenCalledTimes(1);
    });
});

describe('途中の対局があるか', () => {
    it('手を動かしていない対局は数えない', () => {
        const { ui } = open();
        const set = raw => { ui.freeSave = () => raw; };
        set(null);
        expect(ui.hasUnfinished()).toBe(false);
        set({ commands: [] });
        expect(ui.hasUnfinished()).toBe(false);
        set({ commands: [], moved: true });
        expect(ui.hasUnfinished()).toBe(true);
        set({ commands: [{}] });
        expect(ui.hasUnfinished()).toBe(true);
    });
});

describe('今日の問題の結果の主ボタン', () => {
    it('途中の対局があれば、捨てずに続きへ戻る', () => {
        store.set('spider.save', JSON.stringify({ seed: 1, commands: [{ type: 'open' }] }));
        const { ui, called } = open({ resultDaily: true });
        ui.hasUnfinished = () => true;
        ui.playAgain();
        expect(called).toContain('resumeFree');
        expect(called).not.toContain('startFree');
    });

    it('途中の対局がなければ、新しく始める', () => {
        const { ui, called } = open({ resultDaily: true });
        ui.playAgain();
        expect(called).toEqual(['startFree']);
    });
});

describe('窓を開いている間の時間', () => {
    const timer = extra => {
        const { ui } = open({ els: { help: { open: false }, menuDialog: { open: false } }, session: { done: false, elapsed: 0 }, timerSince: null, ...extra });
        return ui;
    };

    it('要望の窓を開いている間は、時計を動かさない', () => {
        vi.stubGlobal('document', { hidden: false, querySelector: () => ({ open: true }) });
        const ui = timer();
        ui.startTimer();
        expect(ui.timerSince).toBe(null);
    });

    it('窓がなければ、時計を動かす', () => {
        vi.stubGlobal('document', { hidden: false, querySelector: () => null });
        const ui = timer();
        ui.startTimer();
        expect(ui.timerSince).not.toBe(null);
    });
});

describe('配置を選んでいる間', () => {
    it('選ぶのをやめれば、途中の対局は残り、負けも付かない', async () => {
        const { ui } = open({ settings: { suits: 1, solvable: true }, session: null, game: null });
        delete ui.startFree;
        const abandon = vi.fn();
        Object.assign(ui, { persist: () => {}, hideCards: () => {}, showGame: () => {}, pickSeed: async () => null, abandonFreeSave: abandon, begin: () => {} });
        await ui.startFree();
        expect(abandon).not.toHaveBeenCalled();
    });
});
