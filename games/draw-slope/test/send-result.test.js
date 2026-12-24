import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sendResult } from '../public/js/send-result.js';
import { pendingResults } from '../public/js/netplay/user-stats.js';

describe('記録への送信', () => {
    beforeEach(() => {
        const items = new Map([['netplay.name', 'あお']]);
        vi.stubGlobal('localStorage', {
            getItem: (key) => items.get(key) ?? null,
            setItem: (key, value) => items.set(key, String(value)),
            removeItem: (key) => items.delete(key)
        });
        // 送れないことにして、待ち行列に残ったものを見る
        vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    });
    afterEach(() => vi.unstubAllGlobals());

    it('解いた局を1回だけ送る', () => {
        const state = { level: 'easy', stage: 2, seed: 123 };
        expect(sendResult(state)).toBe(true);
        expect(sendResult(state)).toBe(false);
        expect(pendingResults()).toMatchObject([{ id: 'draw-slope-easy-2-123', game: 'draw-slope', name: 'あお', outcome: 'win' }]);
    });
});
