// 振動：切れること、対応していない端末では何もしないこと
import { describe, it, expect, vi, afterEach } from 'vitest';
import { canVibrate, vibrate, setVibrate, vibrateOn, initVibrate, MISS } from '../public/js/vibrate.js';

afterEach(() => vi.unstubAllGlobals());

const touch = (matches) => vi.stubGlobal('matchMedia', () => ({ matches }));

initVibrate('whack-mole.vibrate');

describe('振動', () => {
    it('指で触る対応端末だけで振動し、切ると止まる', () => {
        const calls = [];
        vi.stubGlobal('navigator', { vibrate: (pattern) => calls.push(pattern) });
        touch(true);
        setVibrate(true);
        vibrate(MISS);
        setVibrate(false);
        vibrate(MISS);
        expect(vibrateOn()).toBe(false);
        expect(calls).toEqual([MISS]);
    });

    it('対応していない端末と、指で触らない端末では何もしない', () => {
        setVibrate(true);
        vi.stubGlobal('navigator', {});
        touch(true);
        expect(canVibrate()).toBe(false);
        expect(() => vibrate()).not.toThrow();
        const calls = [];
        vi.stubGlobal('navigator', { vibrate: (pattern) => calls.push(pattern) });
        touch(false);
        vibrate();
        expect(calls).toEqual([]);
    });
});
