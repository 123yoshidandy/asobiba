import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sendResult } from '../public/js/send-result.js';
import { pendingResults } from '../public/js/netplay/user-stats.js';

const kicks = (you, cpu) => Array.from({ length: 10 }, (_, i) => {
    const goals = i % 2 === 0 ? you : cpu;
    return { by: i % 2 === 0 ? 'you' : 'cpu', result: Math.floor(i / 2) < goals ? 'goal' : 'save' };
});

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
        [4, 2, 'win'],
        [2, 4, 'loss']
    ])('%i - %i の結果は %s', (you, cpu, outcome) => {
        const state = { kicks: kicks(you, cpu), seed: 123 };
        expect(sendResult(state)).toBe(true);
        expect(sendResult(state)).toBe(false); // 同じ局は1回だけ
        expect(pendingResults()).toMatchObject([{ id: 'penalty-kick-123', game: 'penalty-kick', name: 'あお', outcome }]);
    });
});
