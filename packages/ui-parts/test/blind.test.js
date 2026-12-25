// 目隠し：使う種類と、見せる石
import { describe, expect, it } from 'vitest';
import { activeBlind, nextBlind, stoneVisible } from '../src/blind.js';

describe('目隠し', () => {
    it('終局とオンラインでは使わず、2人で1台なら「相手を隠す」は「直前だけ」になる', () => {
        expect(activeBlind('rival', { over: true })).toBe('off');
        expect(activeBlind('rival', { online: true })).toBe('off');
        expect(activeBlind('rival', { twoPlayers: true })).toBe('latest');
        expect(activeBlind('x')).toBe('off');
        expect(nextBlind('latest', true)).toBe('off');
    });

    it('直前の手と、自分の石（相手を隠すとき）を見せる', () => {
        expect(stoneVisible('latest', { mine: true })).toBe(false);
        expect(stoneVisible('latest', { latest: true })).toBe(true);
        expect(stoneVisible('rival', { mine: true })).toBe(true);
    });
});
