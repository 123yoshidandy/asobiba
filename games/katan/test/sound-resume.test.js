import { describe, it, expect, vi, afterEach } from 'vitest';
import { unlockSound } from '../public/js/sound.js';

afterEach(() => vi.unstubAllGlobals());

describe('効果音の再開', () => {
    it('画面のロックなどで interrupted になったあと、次の操作で再開する', () => {
        const resume = vi.fn(() => Promise.resolve());
        vi.stubGlobal('window', { AudioContext: class { state = 'interrupted'; resume = resume; } });
        unlockSound();
        expect(resume).toHaveBeenCalled();
    });
});
