import { describe, it, expect } from 'vitest';
import { DONE, openRecord, bindRecord, guideStep, hasPlayed } from '../public/js/first-steps.js';
import guide from '../public/js/first-steps-data.js';

const storageOf = (items) => ({ getItem: (key) => items[key] ?? null });

describe('はじめの案内', () => {
    it('遊んだことのない端末にだけ出し、1局で終わる', () => {
        expect(openRecord(null, false)).toBeNull();
        expect(openRecord(null, true)).toBe(DONE);
        expect(openRecord(DONE, false)).toBe(DONE);
        const record = bindRecord(null, 7);
        expect(record).toEqual({ id: 7, step: 0 });
        expect(openRecord(record, true)).toEqual(record);
        expect(bindRecord(record, 7)).toBe(record);
        expect(bindRecord(record, 8)).toBe(DONE);
        expect(bindRecord({ id: null, step: 0 }, 8)).toEqual({ id: 8, step: 0 });
    });

    it('最近遊んだ印か、始めた設定があれば、遊んだことがある', () => {
        expect(hasPlayed(guide, storageOf({}))).toBe(false);
        expect(hasPlayed(guide, storageOf({ 'portal.recent': JSON.stringify([{ game: 'brass-birmingham', at: 1 }]) }))).toBe(true);
        const key = guide.playedKeys?.at(-1) ?? 'brass-birmingham.settings.start';
        expect(hasPlayed(guide, storageOf({ [key]: '{}' }))).toBe(true);
    });

    it('段は3〜5で、おすすめの手から押す所を決める', () => {
        expect(guide.count).toBeGreaterThanOrEqual(3);
        expect(guide.count).toBeLessThanOrEqual(5);
        expect(guideStep(guide, 0, null, null)).toEqual({ done: false, targets: [] });
        expect(guideStep(guide, guide.count, null, null).done).toBe(true);
        const { targets } = guideStep(guide, 0, { type: 'loan', card: 'c1' }, {});
        expect(targets.map(([target]) => target)).toContain('#work [data-act="mode"][data-arg="loan"]');
        expect(targets.every(([, text]) => text.length > 0)).toBe(true);
        expect(guideStep(guide, 0, { type: 'unknown' }, {}).targets).toEqual([]);
    });
});
