import { describe, it, expect } from 'vitest';
import { loadStash, putStash, keepSpot, STASH_KEY } from '../public/js/stash.js';
import { saveWin, loadWins, BIND_TEAMS_KEY } from '../public/js/record.js';
import { foeHtml } from '../public/js/gym-view.js';
import { recordHtml } from '../public/js/record-view.js';
import { defaultTeam } from '../public/js/team.js';

const withStore = (run) => {
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    try {
        run(store);
    } finally {
        delete globalThis.localStorage;
    }
};

describe('編成の控えと、勝った編成', () => {
    it('3枠。空き・壊れた値・使えない編成は null で、ほかの枠はそのまま', () => withStore((store) => {
        expect(loadStash()).toEqual([null, null, null]);
        expect(putStash(1, defaultTeam())).toBe(true);
        expect(loadStash()).toEqual([null, defaultTeam(), null]);
        for (const text of ['{', '3', '{"slots":5}']) {
            store.set(STASH_KEY, text);
            expect(loadStash()).toEqual([null, null, null]);
        }
        store.set(STASH_KEY, JSON.stringify({ v: 1, slots: ['x', [null], defaultTeam()] }));
        expect(loadStash()).toEqual([null, null, defaultTeam()]);
    }));

    it('編成を残す枠は、同じ編成の枠か、最初の空き。読めない値の枠は空きとみなさない', () => withStore((store) => {
        const other = defaultTeam().reverse();
        expect(keepSpot(defaultTeam())).toEqual({ at: 0, had: false });
        putStash(2, defaultTeam());
        expect(keepSpot(defaultTeam())).toEqual({ at: 2, had: true });
        store.set(STASH_KEY, JSON.stringify({ v: 1, slots: ['x', null, defaultTeam()] }));
        expect(keepSpot(other)).toEqual({ at: 1, had: false });
        putStash(1, other);
        expect(keepSpot([...other.slice(1), other[0]])).toBe(null);
    }));

    it('しばりで勝った編成は、ふつうの勝ちとは別に残り、紹介と記録から呼べる', () => withStore(() => {
        saveWin('g1', [{ seat: 0, command: { type: 'team', team: defaultTeam() } }], BIND_TEAMS_KEY);
        expect(loadWins()).toEqual({});
        expect(loadWins(BIND_TEAMS_KEY)).toEqual({ g1: defaultTeam() });
        const foe = foeHtml('g1', {}, [], [], null, { bind: defaultTeam() });
        expect(foe.includes('data-kind="bind"') && !foe.includes('data-kind="win"')).toBe(true);
        expect(foeHtml('g1', {}).includes('data-use')).toBe(false);
        const record = recordHtml({ progress: { g1: 1 }, solved: new Set(), best: 0, wins: {}, bindTeams: { g1: defaultTeam() } });
        expect(record.includes('しばりで勝った編成')).toBe(true);
    }));
});
