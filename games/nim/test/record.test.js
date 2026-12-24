// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('結果の窓が出る前に離れたときの、勝敗の記録', () => {
    let store;
    beforeEach(() => {
        store = new Map([['netplay.name', 'たろう']]);
        vi.stubGlobal('localStorage', {
            getItem: key => store.get(key) ?? null,
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key)
        });
        // 送信はさせない（送れないものは、待ち行列に残る）
        vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    });
    afterEach(() => vi.unstubAllGlobals());

    const queued = () => JSON.parse(store.get('netplay.statsQueue') ?? '[]');
    const leave = (phase) => {
        const ui = Object.create(UI.prototype);
        Object.assign(ui, {
            controller: { isOnline: false, game: { options: { seed: 7 }, players: [{ isCPU: false }, { isCPU: true }] }, stop: () => {} },
            view: { phase, winners: [0], you: 0, players: [{}, {}] },
            clearTimers: () => {}
        });
        ui.stopGame();
    };

    it('終局のまま画面を離れると記録する', () => {
        leave('end');
        expect(queued().map(r => [r.id, r.outcome])).toEqual([['nim-7', 'win']]);
    });

    it('対戦の途中で離れても記録しない', () => {
        leave('play');
        expect(queued()).toEqual([]);
    });
});

describe('待った', () => {
    it('取り消した結果の記録を、次の結果の窓に持ち越さない', () => {
        vi.stubGlobal('document', { querySelector: () => ({ close() {} }) });
        const ui = Object.create(UI.prototype);
        Object.assign(ui, {
            controller: { isOnline: false, undo: () => true },
            lastRecord: { bestStreak: true },
            resultTimer: null,
            clearTimers: () => {},
            begin: () => {}
        });
        ui.undo();
        expect(ui.lastRecord).toBeNull();
        vi.unstubAllGlobals();
    });
});
