// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame, applyCommand, legalCommands } from '../public/js/game.js';

let store;
beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const open = (fields = {}) => {
    const called = [];
    const ui = Object.assign(Object.create(UI.prototype), { armed: null }, fields);
    for (const name of ['startFree', 'resumeFree', 'closeDialogs', 'stopTimer', 'hideTiles']) ui[name] = () => called.push(name);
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
        store.set('wagashi-match.save', JSON.stringify({ seed: 1, commands: [{ type: 'open' }] }));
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

describe('時間制限の続き', () => {
    const begin = (mode, moves) => {
        const setup = { seed: 1, mode };
        const game = createGame(setup);
        const commands = [];
        if (moves) {
            expect(applyCommand(game, legalCommands(game)[0]).ok).toBe(true);
            commands.push(...game.commands);
        }
        const { ui } = open({ token: 0, timerSince: null });
        for (const name of ['clearHint', 'measure', 'paint', 'updateInfo', 'updateActions', 'persist']) ui[name] = () => {};
        ui.begin({ kind: 'free', ...setup, elapsed: 0, hints: 0 }, commands, false);
        return ui.timerSince !== null;
    };

    it('1手でも打っていれば、開いた時点から時計が進む。打つ前と、手数制限では進まない', () => {
        vi.stubGlobal('document', { hidden: false });
        expect(begin('time', 1)).toBe(true);
        expect(begin('time', 0)).toBe(false);
        expect(begin('moves', 1)).toBe(false);
    });
});

describe('窓を開いている間の時間', () => {
    const playing = (fields = {}) => Object.assign(Object.create(UI.prototype), {
        covered: false, timerSince: null, timerArmed: true, race: null,
        session: { elapsed: 0, done: false }, game: { over: false }, els: { game: { hidden: false } }
    }, fields);

    it('メニュー・遊び方を開いている間は止まり、閉じたら進む', () => {
        vi.stubGlobal('document', { hidden: false });
        const ui = playing();
        ui.startTimer();
        ui.setCovered(true);
        expect(ui.timerSince).toBe(null);
        ui.startTimer();
        expect(ui.timerSince).toBe(null);
        ui.setCovered(false);
        expect(ui.timerSince).not.toBe(null);
    });

    it('オンラインは止めない', () => {
        vi.stubGlobal('document', { hidden: false });
        const ui = playing({ session: { elapsed: 0, done: false, online: true } });
        ui.startTimer();
        ui.setCovered(true);
        expect(ui.timerSince).not.toBe(null);
    });
});
