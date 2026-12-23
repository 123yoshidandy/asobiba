// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('勝敗の記録', () => {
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
    // 演出の途中（timer が残っている）で、ビューを受け取ったところ
    const receive = (view, isOnline = false) => {
        const ui = Object.create(UI.prototype);
        Object.assign(ui, {
            controller: { isOnline, game: { options: { seed: 7 } }, getView: () => view },
            queue: [], timer: 1, paused: false, lastSeq: 0
        });
        ui.onUpdate();
        ui.onUpdate();
    };
    const view = phase => ({ phase, winners: [0], you: 0, players: [{}, {}], events: [] });

    it('終局のビューを受け取った時点で、結果の窓を待たずに1回だけ記録する', () => {
        receive(view('end'));
        expect(queued().map(r => [r.id, r.outcome])).toEqual([['kings-corner-7', 'win']]);
    });

    it('対戦の途中と、オンライン対戦では記録しない', () => {
        receive(view('play'));
        receive(view('end'), true);
        expect(queued()).toEqual([]);
    });
});
