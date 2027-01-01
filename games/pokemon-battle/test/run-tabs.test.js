// ファクトリーとリーグ戦を、2つのタブで開いたとき
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as Factory from '../public/js/factory.js';
import LeagueScreen from '../public/js/league-ui.js';
import * as League from '../public/js/league.js';
import { defaultTeam } from '../public/js/team.js';

vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));

let data;
beforeEach(() => {
    data = new Map();
    globalThis.localStorage = {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, String(value)),
        removeItem: (key) => data.delete(key)
    };
    globalThis.document = { getElementById: () => ({ addEventListener() {} }) };
});

describe('別のタブで進んだ挑戦', () => {
    it('やめた挑戦の対戦は、新しい挑戦の連勝に数えない', () => {
        const old = Factory.draft(Factory.newRun(1), [0, 1, 2, 3, 4, 5]);
        const record = Factory.battleSetup(old, 'me');
        const now = Factory.draft(Factory.newRun(2), [0, 1, 2, 3, 4, 5]);
        expect(Factory.settle(now, record, { winner: 0 })).toBeNull();
        expect(Factory.settle(old, record, { winner: 0 }).streak).toBe(1);
    });

    it('リーグ戦の古い画面は、進んだ分を上書きせずに読み直す', () => {
        const shown = [];
        const screen = new LeagueScreen({ toast: (text) => shown.push(text) });
        screen.show = () => { screen.run = League.loadLeague(); screen.seen = JSON.stringify(screen.run); };
        screen.keep(League.newLeague(1, defaultTeam()));
        expect(screen.stale()).toBe(false);
        League.saveLeague({ ...screen.run, wins: 2 });
        expect(screen.stale()).toBe(true);
        expect(screen.run.wins).toBe(2);
        expect(shown).toHaveLength(1);
    });
});
