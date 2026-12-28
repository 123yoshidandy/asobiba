// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

describe('対戦の終局のあとの「元に戻す」', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('打ち直して終えても、成績は1局に1回だけ数える', () => {
        const store = new Map();
        vi.stubGlobal('localStorage', {
            getItem: key => store.get(key) ?? null,
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key)
        });
        vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
        const ui = Object.assign(Object.create(UI.prototype), {
            session: { mode: 'duel', online: false, foe: 'normal' },
            game: { seed: 1, layout: 'small', winner: 0, scores: [2, 1] },
            stopTimer: () => {}, updateInfo: () => {}, updateActions: () => {}
        });
        ui.finishDuel();
        ui.cancelResult?.();
        ui.session.done = false;
        ui.finishDuel();
        ui.cancelResult?.();
        const stats = [...store.entries()].find(([key]) => key.endsWith('duelStats'));
        expect(JSON.parse(stats[1]).normal.played).toBe(1);
    });
});
