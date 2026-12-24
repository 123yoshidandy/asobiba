import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sendResult } from '../public/js/send-result.js';
import { pendingResults } from '../public/js/netplay/user-stats.js';

// 延長を使い切った長さにする（同点・同じ距離なら引き分け）
const shots = (you, cpu) => Array.from({ length: 20 }, () => ({ you: { score: you, d: 1 }, cpu: { score: cpu, d: 1 } }));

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
        [{ shots: shots(10, 1) }, 'win'],
        [{ shots: shots(1, 10) }, 'loss'],
        [{ shots: shots(5, 5) }, 'draw']
    ])('%o の結果は %s', (state, outcome) => {
        expect(sendResult({ ...state, seed: 123 })).toBe(true);
        expect(sendResult({ ...state, seed: 123 })).toBe(false); // 同じ局は1回だけ
        expect(pendingResults()).toMatchObject([{ id: 'archery-123', game: 'archery', name: 'あお', outcome }]);
    });
});
