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
        [{ mode: 'cpu', over: { loser: 1 } }, 'win'],
        [{ mode: 'cpu', over: { loser: 0 } }, 'loss'],
        [{ mode: 'solo', over: { loser: 0 } }, null]
    ])('%o の結果は %s', (state, outcome) => {
        expect(sendResult({ ...state, seed: 123 })).toBe(true);
        expect(sendResult({ ...state, seed: 123 })).toBe(false); // 同じ局は1回だけ
        expect(pendingResults()).toMatchObject([{ id: 'animal-stack-123', game: 'animal-stack', name: 'あお', outcome }]);
    });

    it('1台を2人で遊ぶ対戦は送らない', () => {
        expect(sendResult({ ...{ mode: 'two', over: { loser: 0 } }, seed: 1 })).toBe(false);
        expect(pendingResults()).toEqual([]);
    });
});
