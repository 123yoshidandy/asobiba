import { describe, it, expect } from 'vitest';
import { saveWin, loadWins, GYM_TEAMS_KEY } from '../public/js/record.js';
import { recordHtml } from '../public/js/record-view.js';
import { defaultTeam } from '../public/js/team.js';
import { GYMS } from '../public/js/gym.js';
import { PUZZLES } from '../public/js/puzzle-data.js';

const withStore = (run) => {
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    try {
        run(store);
    } finally {
        delete globalThis.localStorage;
    }
};
const commands = (team) => [{ seat: 0, command: { type: 'team', team } }];

describe('記録', () => {
    it('ジムごとに、最後に勝った編成を残す', () => withStore(() => {
        expect(loadWins()).toEqual({});
        saveWin('g1', commands(defaultTeam()));
        const other = defaultTeam().map(t => ({ ...t, item: null }));
        saveWin('g2', commands(other));
        saveWin('g2', commands(defaultTeam()));
        expect(loadWins()).toEqual({ g1: defaultTeam(), g2: defaultTeam() });
    }));

    it('壊れた値や、今はない技の編成があっても読める', () => withStore((store) => {
        for (const text of ['{', '[]', '3', 'null']) {
            store.set(GYM_TEAMS_KEY, text);
            expect(loadWins()).toEqual({});
        }
        const old = defaultTeam();
        old[0].moves = ['nothing', ...old[0].moves.slice(1)];
        store.set(GYM_TEAMS_KEY, JSON.stringify({ g1: old, g2: [null], g3: 'x', zzz: 1 }));
        expect(loadWins()).toEqual({ g1: false, g2: false, g3: false });
    }));

    it('開いていない相手と問題は押せない。編成がない突破ずみは、その旨を出す', () => {
        const html = recordHtml({ progress: { g1: 1 }, solved: new Set([1]), best: 3, wins: {} });
        expect(html.includes('data-gym="g2">')).toBe(true);
        expect(html.includes('data-gym="g3" disabled')).toBe(true);
        expect(html.includes('勝った編成は残っていません')).toBe(true);
        expect(html.includes('data-puzzle="1"')).toBe(false);
        expect(html.includes(`data-puzzle="${PUZZLES.length}" disabled`)).toBe(true);
        expect(html.includes('最高 3 連勝')).toBe(true);
        const won = recordHtml({ progress: { g1: 7 }, solved: new Set(), best: 0, wins: { g1: defaultTeam() }, undo: 'g1' });
        expect(won.includes('data-use="g1"') && won.includes('data-undo') && won.includes('星を全部取りました')).toBe(true);
        expect(won.includes(`星 3／${GYMS.length * 3}`)).toBe(true);
    });
});
