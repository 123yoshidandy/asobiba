import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultTeam, loadTeam, saveTeam } from '../public/js/team.js';

const storage = (full) => {
    const map = new Map();
    return {
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => {
            if (full.key === k) throw new Error('quota');
            map.set(k, String(v));
        }
    };
};

describe('編成の保存が途中で書けないとき', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('2つ目のキーだけ書けなければ、前の編成がそのまま残る', () => {
        const full = { key: null };
        vi.stubGlobal('localStorage', storage(full));
        const before = defaultTeam();
        before[0].rules = [{ cond: 'canKo', act: 'ko' }]; // 前の版の写しには入らないルール
        expect(saveTeam(before)).toBe(true);

        full.key = 'pokemon-battle.team5';
        const after = [...before].reverse();
        expect(saveTeam(after)).toBe(false);
        expect(loadTeam()).toEqual(before);
    });
});
