import { describe, it, expect } from 'vitest';
import { activeBlind, blindChoices, nextBlind, normalizeBlind, stoneVisible } from '../public/js/blind.js';

describe('目隠し', () => {
    it('知らない値は、目隠しなし', () => {
        expect(normalizeBlind(undefined)).toBe('off');
        expect(normalizeBlind(true)).toBe('off');
        expect(normalizeBlind('rival')).toBe('rival');
    });

    it('2人で1台では、相手を隠すは選べない', () => {
        expect(blindChoices(true)).toEqual(['off', 'latest']);
        expect(nextBlind('latest', true)).toBe('off');
        expect(nextBlind('latest', false)).toBe('rival');
        expect(activeBlind('rival', { twoPlayers: true })).toBe('latest');
    });

    it('終わったあとと、オンラインでは、全部見せる', () => {
        expect(activeBlind('latest', { over: true })).toBe('off');
        expect(activeBlind('rival', { online: true })).toBe('off');
    });

    it('直前だけ見える／相手を隠す', () => {
        expect(stoneVisible('off', {})).toBe(true);
        expect(stoneVisible('latest', { mine: true })).toBe(false);
        expect(stoneVisible('latest', { latest: true })).toBe(true);
        expect(stoneVisible('rival', { mine: true })).toBe(true);
        expect(stoneVisible('rival', {})).toBe(false);
        expect(stoneVisible('rival', { latest: true })).toBe(true);
    });
});
