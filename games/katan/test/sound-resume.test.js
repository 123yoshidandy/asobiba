import { describe, it, expect, vi, afterEach } from 'vitest';
import { unlockSound } from '../public/js/sound.js';

// music.js は読み込んだ時点で画面に触れるので、代わりを置く（効果音は入）
vi.mock('../public/js/music.js', () => ({ music: { getSettings: () => ({ effects: true }) } }));

afterEach(() => vi.unstubAllGlobals());

describe('効果音の再開', () => {
    it('画面のロックなどで interrupted になったあと、次の操作で再開する', () => {
        const resume = vi.fn(() => Promise.resolve());
        vi.stubGlobal('window', { AudioContext: class { state = 'interrupted'; resume = resume; } });
        unlockSound();
        expect(resume).toHaveBeenCalled();
    });
});
