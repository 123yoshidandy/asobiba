import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import LocalGameController from '../public/js/game-controller.js';
import { defaultTeam } from '../public/js/team.js';
import { PROGRESS_KEY } from '../public/js/gym.js';
import * as L from '../public/js/league.js';
import { leagueRowHtml, leagueReadyHtml, leagueEndLines } from '../public/js/league-view.js';

const win = { winner: 0 };
const start = (seed = 3) => L.newLeague(seed, defaultTeam());
const record = (run) => {
    const n = run.wins + 1;
    return { options: { league: n, seed: L.leagueSetup({ ...run, phase: 'ready' }, 'A').options.seed }, commands: [] };
};
const withStore = (body) => {
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    try {
        body(store);
    } finally {
        delete globalThis.localStorage;
    }
};

describe('リーグ戦', () => {
    it('ジムのチャンピオンを突破すると開く', () => withStore((store) => {
        expect(L.isLeagueOpen()).toBe(false);
        expect(leagueRowHtml(false, null, L.loadLeagueBest()).includes('disabled')).toBe(true);
        store.set(PROGRESS_KEY, '{"champion":1}');
        expect(L.isLeagueOpen()).toBe(true);
    }));

    it('相手は四天王4人とチャンピオンの順で、手持ちとマップはジムと同じ。どの対戦も正しく始まる', () => {
        expect(L.FOES.map(g => g.id)).toEqual(['e1', 'e2', 'e3', 'e4', 'champion']);
        const run = start();
        L.FOES.forEach((foe, i) => {
            const setup = L.leagueSetup({ ...run, wins: i }, 'A');
            expect([setup.options.level, setup.options.map, setup.options.league]).toEqual(['strong', foe.map, i + 1]);
            expect([setup.options.gym, setup.options.ai]).toEqual([undefined, undefined]);
            expect(setup.foeTeam).toEqual(foe.team);
            const game = new Game(setup.players, setup.options);
            expect(game.applyCommand(0, { type: 'team', team: setup.team }), game.lastError).toBe(true);
            expect(game.applyCommand(1, { type: 'team', team: setup.foeTeam }), game.lastError).toBe(true);
        });
    });

    it('編成は始めたときの写し。並べ替えても中身は変わらない', () => {
        const mine = defaultTeam();
        const run = L.newLeague(1, mine);
        const before = structuredClone(run.team);
        mine[0].moves.reverse();
        mine[0].item = null;
        mine.reverse();
        expect(run.team).toEqual(before);
        const next = L.reorderLeague(run, 0, 5);
        expect([next.team[0], next.team[5]]).toEqual([before[5], before[0]]);
        expect(next.team.slice(1, 5)).toEqual(before.slice(1, 5));
        expect(L.leagueSetup(next, 'A').options).toEqual(L.leagueSetup(run, 'A').options);
        expect(L.reorderLeague(run, 0, 0)).toBe(null);
        expect(L.reorderLeague(run, 0, 6)).toBe(null);
        for (const phase of ['battle', 'over', 'clear']) expect(L.reorderLeague({ ...run, phase }, 0, 1)).toBe(null);
        expect(leagueReadyHtml(next).includes('data-pos="0"')).toBe(true);
        expect(L.newLeague(1, [])).toBe(null);
    });

    it('段階は1回ずつ進み、5人破ると制覇', () => {
        let run = start();
        for (let n = 1; n <= 5; n++) {
            const playing = L.settleLeague(run, record(run), null);
            expect(playing.phase).toBe('battle');
            expect(L.leagueSetup(playing, 'A')).toBe(null);
            const won = L.settleLeague(playing, record(run), win);
            expect([won.phase, won.wins]).toEqual([n === 5 ? 'clear' : 'ready', n]);
            expect(L.settleLeague(won, record(run), win)).toBe(null);
            expect(won.team).toEqual(run.team);
            run = won;
        }
        expect(leagueEndLines(run)).toEqual(['5人抜き。リーグ制覇です']);
    });

    it('負けと引き分けで終わる。別の挑戦の記録では進まない', () => {
        const run = { ...start(), wins: 2, before: 4 };
        for (const winner of [1, null]) {
            const over = L.settleLeague(run, record(run), { winner });
            expect([over.phase, over.wins]).toEqual(['over', 2]);
            expect(L.settleLeague(over, record(run), win)).toBe(null);
            expect(leagueEndLines(over)).toEqual(['3人目（四天王3 ヨミ）で止まりました', '最高記録の4人突破まで、あと2人でした']);
        }
        expect(L.settleLeague(start(4), record(start(3)), win)).toBe(null);
    });

    it('最高の人数・制覇した回数・最高記録の編成を残す', () => withStore((store) => {
        expect(L.loadLeagueBest()).toEqual({ wins: 0, clears: 0, team: null });
        const run = start();
        L.recordLeagueWin({ ...run, wins: 3 });
        expect([L.loadLeagueBest().wins, L.loadLeagueBest().team]).toEqual([3, run.team]);
        const other = L.reorderLeague(run, 0, 1);
        L.recordLeagueWin({ ...other, wins: 2 });
        expect(L.loadLeagueBest().team).toEqual(run.team);
        L.recordLeagueWin({ ...other, phase: 'clear', wins: 5 });
        L.recordLeagueWin({ ...run, wins: 1 });
        expect(L.loadLeagueBest()).toEqual({ wins: 5, clears: 1, team: other.team });
        for (const text of ['{', '3', '{"v":1,"wins":9,"clears":0}']) {
            store.set(L.LEAGUE_BEST_KEY, text);
            expect(L.loadLeagueBest()).toEqual({ wins: 0, clears: 0, team: null });
        }
    }));

    it('対戦の途中の記録から同じ局面が続く。普通の「続きから」とジムの記録には触らない', () => withStore((store) => {
        L.saveLeague(start());
        const setup = L.leagueSetup(L.loadLeague(), 'A');
        const keep = (game) => L.saveLeague(L.settleLeague(L.loadLeague(), game.persist(), game.result) ?? L.loadLeague());
        const first = new LocalGameController({ ...setup, store: keep });
        expect([first.league, first.gym, first.factory]).toEqual([1, null, null]);
        const saved = L.loadLeague();
        expect(saved.phase).toBe('battle');
        const again = new LocalGameController({ ...saved.battle, store: keep });
        expect(again.game.persist()).toEqual(first.game.persist());
        expect([...store.keys()]).toEqual([L.LEAGUE_KEY]);
    }));

    it('壊れた保存は捨てる', () => withStore((store) => {
        const run = start();
        expect(L.checkLeague(run)).toEqual(run);
        const bad = [null, 1, { ...run, phase: 'x' }, { ...run, team: [] }, { ...run, wins: -1 }, { ...run, wins: 5 },
            { ...run, phase: 'clear' }, { ...run, phase: 'battle', battle: null }, { ...run, seed: 'a' }];
        for (const value of bad) expect(L.checkLeague(value)).toBe(null);
        store.set(L.LEAGUE_KEY, '{');
        expect(L.loadLeague()).toBe(null);
    }));
});
