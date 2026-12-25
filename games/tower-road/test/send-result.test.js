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

    it.each([
        [{ phase: 'won' }, 'win'],
        [{ phase: 'lost' }, 'loss']
    ])('%o の結果は %s', (state, outcome) => {
        expect(sendResult({ ...state, startedAt: 123 })).toBe(true);
        expect(sendResult({ ...state, startedAt: 123 })).toBe(false); // 同じ局は1回だけ
        expect(sendResult({ ...state, startedAt: 456 })).toBe(true);  // 次の局は別に数える
        expect(pendingResults()).toMatchObject([
            { id: 'tower-road-123', game: 'tower-road', name: 'あお', outcome },
            { id: 'tower-road-456', game: 'tower-road', name: 'あお', outcome }
        ]);
    });
});
