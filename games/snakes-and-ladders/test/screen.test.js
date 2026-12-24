// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';

const view = { phase: 'roll', turn: 1, you: 0, players: [{ name: 'あなた' }, { name: 'CPU1' }] };
const screen = (over) => Object.assign(Object.create(UI.prototype), { view, picking: false, busy: false, moving: null, lastLog: 'あなた：はしごで 57マス目へ上がった', ...over });

describe('画面の出し方', () => {
    afterEach(() => vi.restoreAllMocks());

    it('動きの間は結果を言わず、終わってから出す', () => {
        expect(screen({ busy: true, moving: 0 }).statusText()).toBe('あなたが進んでいます');
        expect(screen({ busy: true, moving: 1 }).statusText()).toBe('CPU1が進んでいます');
        expect(screen().statusText()).toBe('あなた：はしごで 57マス目へ上がった');
    });

    it('出来事から、最後に出た目を拾う（続きからのサイコロ）', () => {
        const ui = screen();
        expect(ui.lastRollOf([{ type: 'roll', value: 2 }, { type: 'roll', value: 6, picked: true }, { type: 'turn' }])).toBe(6);
        expect(ui.lastRollOf([{ type: 'turn' }])).toBeNull();
    });

    it('目のボタンに切り替えた直後は押しを受けない。キーボードは通す', () => {
        const ui = screen({ pickShownAt: 1000 });
        vi.spyOn(performance, 'now').mockReturnValue(1300);
        expect(ui.tooSoonAfterSwitch({ detail: 1 })).toBe(true);
        expect(ui.tooSoonAfterSwitch({ detail: 0 })).toBe(false);
        performance.now.mockReturnValue(1450);
        expect(ui.tooSoonAfterSwitch({ detail: 1 })).toBe(false);
    });
});
