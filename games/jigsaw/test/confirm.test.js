// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

const button = () => ({ innerHTML: '元', set textContent(value) { this.innerHTML = value; } });
const open = () => Object.assign(Object.create(UI.prototype), { armed: null });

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
});

describe('窓を開いている間の時間', () => {
    const playing = online => Object.assign(open(), {
        covered: false, resumeAfter: false, timerSince: null,
        session: { elapsed: 0, done: false, online }, game: { won: false }, els: { game: { hidden: false } }
    });
    const withDocument = run => {
        const before = globalThis.document;
        globalThis.document = { hidden: false };
        try { run(); } finally { globalThis.document = before; }
    };

    it('開くと止まり、閉じると続きから。開いている間は動き出さない', () => withDocument(() => {
        const ui = playing(false);
        ui.startTimer();
        ui.setCovered(true);
        ui.startTimer();
        expect(ui.timerSince).toBeNull();
        ui.setCovered(false);
        expect(ui.timerSince).not.toBeNull();
    }));

    it('ホームへ戻った後・クリアした後は、動き出さない', () => withDocument(() => {
        for (const change of [ui => { ui.els.game.hidden = true; }, ui => { ui.game.won = true; }]) {
            const ui = playing(false);
            ui.startTimer();
            ui.setCovered(true);
            change(ui);
            ui.setCovered(false);
            expect(ui.timerSince).toBeNull();
        }
    }));

    it('オンラインは止めない', () => withDocument(() => {
        const ui = playing(true);
        ui.startTimer();
        ui.setCovered(true);
        expect(ui.timerSince).not.toBeNull();
    }));
});
