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
    const screen = (over, isOnline = false) => {
        const ui = Object.create(UI.prototype);
        Object.assign(ui, {
            controller: { isOnline, game: { options: { seed: 7 } }, stop: () => {} },
            view: { phase: over ? 'end' : 'play', winners: [0], you: 0, players: [{}, {}] },
            resultTimer: () => {}
        });
        return ui;
    };
    const recorded = () => queued().map(r => [r.id, r.outcome]);

    it('終局のまま画面を離れると記録し、重ねて呼んでも1回', () => {
        const ui = screen(true);
        ui.recordFinished();
        ui.stopGame();
        expect(recorded()).toEqual([['blokus-7', 'win']]);
    });

    it('対戦の途中（待ったで取り消したあとも同じ）と、オンラインでは記録しない', () => {
        screen(false).stopGame();
        screen(true, true).stopGame();
        expect(recorded()).toEqual([]);
    });
});
