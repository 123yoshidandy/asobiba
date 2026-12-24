import { describe, it, expect, beforeEach } from 'vitest';
import { load, save, saveResume } from '../public/js/storage.js';

const data = new Map();
let full = false;
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); data.set(k, String(v)); },
    removeItem: (k) => data.delete(k)
};

describe('保存がいっぱいのとき', () => {
    beforeEach(() => { data.clear(); full = false; });

    it('途中の保存は古い局面を残さず、成績は前の値が残る', () => {
        saveResume('save', { n: 1 });
        save('stats', { wins: 3 });
        full = true;
        saveResume('save', { n: 2 });
        save('stats', { wins: 4 });
        expect(load('save')).toBeNull();
        expect(load('stats')).toEqual({ wins: 3 });
    });
});
