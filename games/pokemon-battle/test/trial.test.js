import { describe, it, expect } from 'vitest';
import { playMatch, emptyStats, addMatch, runTrial, standouts, topFoes, isLuck, teamSig, trialGames, loadHistory, recordTrial, previousRecord, TRIAL_KEY } from '../public/js/trial.js';
import { startTrial } from '../public/js/trial-thread.js';
import { trialResultHtml, trialSetupHtml } from '../public/js/trial-view.js';
import { defaultTeam } from '../public/js/team.js';
import { gymById } from '../public/js/gym.js';

const finish = (steps) => {
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value;
};

describe('編成を試す', () => {
    const setup = { team: defaultTeam(), control: 'tactics', level: 'normal', games: 12 };

    it('勝敗とたおした数が、対戦そのものの結果と合う', () => {
        const stats = emptyStats(setup.games);
        const matches = [];
        for (let n = 0; n < setup.games; n++) {
            const match = finish(playMatch(setup.team, setup, n));
            expect(match.game.isOver()).toBe(true);
            expect(match.game.first).toBe(n % 2);
            matches.push(match);
            addMatch(stats, match);
        }
        const results = matches.map(m => m.game.result);
        expect(stats.wins).toBe(results.filter(r => r.winner === 0).length);
        expect(stats.losses).toBe(results.filter(r => r.winner === 1).length);
        expect(stats.wins + stats.losses + stats.draws).toBe(setup.games);
        expect(stats.fallen).toBe(results.reduce((sum, r) => sum + 6 - r.left[1], 0));
        for (const { game, kills, falls } of matches) {
            expect(falls.filter(f => f === null).length).toBe(game.result.left[0]);
            expect(kills.reduce((a, b) => a + b, 0) <= 6 - game.result.left[1]).toBe(true);
        }
        expect(stats.units.reduce((a, u) => a + u.survived, 0)).toBe(results.reduce((sum, r) => sum + r.left[0], 0));
        expect(finish(runTrial(setup))).toEqual(stats);
        // 分けて足しても、一度に試したときと同じ
        const half = finish(runTrial({ ...setup, games: 5 }));
        expect(finish(runTrial({ ...setup, games: 7, base: half }))).toEqual(stats);
        expect(half.games).toBe(5);
    });

    it('ジムの相手は、本番と同じ手持ち・マップ・強さ・先手で戦う', () => {
        const gym = gymById('g4');
        for (let n = 0; n < 2; n++) {
            const { game } = finish(playMatch(defaultTeam(), { control: 'tactics', level: 'easy', gym: 'g4' }, n));
            expect([game.first, game.options.level, game.options.gym, game.options.map]).toEqual([0, gym.level, 'g4', gym.map]);
            expect(game.sides[1].units.map(u => u.id)).toEqual(gym.team.map(u => u.id));
        }
        expect([trialGames('tactics', 'easy', 'g4'), trialGames('tactics', 'strong', 'g1')]).toEqual([100, 200]);
        const html = trialSetupHtml({ control: 'tactics', level: 'easy', gym: 'g4', running: false });
        expect(html.includes('ジム4') && html.includes('100試合')).toBe(true);
    });

    it('画面に、勝率と試合の数・印の言葉を出す', () => {
        const stats = finish(runTrial(setup));
        const html = trialResultHtml(stats, { ...setup, previous: null });
        expect(html.includes(`（${setup.games}試合）`)).toBe(true);
        expect(html.includes('いちばん働いた')).toBe(true);
        expect(trialSetupHtml({ ...setup, running: false }).includes('ふつう')).toBe(true);
    });

    it('「つよい」でも動き、相手と編成は変えない', () => {
        const team = defaultTeam();
        const before = JSON.stringify(team);
        const match = finish(playMatch(team, { control: 'strong', level: 'easy' }, 0));
        expect(match.game.isOver()).toBe(true);
        expect(JSON.stringify(team)).toBe(before);
    });

    it('印と、苦手な相手の上位3つ', () => {
        const stats = emptyStats(4);
        stats.games = 4;
        stats.units.forEach(u => { u.survived = 4; });
        stats.units[2].kills = 5;
        stats.units[4] = { kills: 1, survived: 1, fallRounds: 6 };
        stats.units[5] = { kills: 0, survived: 1, fallRounds: 12 };
        expect(standouts(stats)).toEqual({ best: 2, early: 4 });
        stats.foes = { gengar: 1, snorlax: 3, lapras: 2, golem: 1 };
        expect(topFoes(stats).map(f => f.id)).toEqual(['snorlax', 'lapras', 'gengar']);
    });

    it('差が偶然の範囲かを見分ける', () => {
        expect(isLuck({ wins: 4, games: 8 }, { wins: 5, games: 8 })).toBe(true);
        expect(isLuck({ wins: 40, games: 200 }, { wins: 120, games: 200 })).toBe(false);
        expect(isLuck({ wins: 8, games: 8 }, { wins: 8, games: 8 })).toBe(true);
        expect(trialGames('strong', 'strong') % 2).toBe(0);
    });

    it('前に試した別の編成を引く。壊れた値は捨てる', () => {
        const store = new Map();
        globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
        try {
            const a = { team: defaultTeam(), control: 'tactics', level: 'normal' };
            const b = { ...a, team: a.team.map((t, i) => (i ? t : { ...t, item: null })) };
            recordTrial(a, { wins: 3, games: 8 });
            expect(previousRecord(loadHistory(), a)).toBe(null);
            expect(previousRecord(loadHistory(), b).wins).toBe(3);
            expect(previousRecord(loadHistory(), { ...b, level: 'strong' })).toBe(null);
            const ruled = { ...a, team: a.team.map(t => ({ ...t, rules: [] })) };
            expect(teamSig(ruled.team, 'strong')).toBe(teamSig(a.team, 'strong'));
            expect(teamSig(ruled.team, 'tactics') === teamSig(a.team, 'tactics')).toBe(false);
            // ジムの相手の結果は、CPU の結果と混ぜず、CPU の履歴も押し出さない
            expect(previousRecord(loadHistory(), { ...b, gym: 'g4' })).toBe(null);
            for (let n = 0; n < 15; n++) recordTrial({ ...a, gym: 'g4', team: a.team.map((u, i) => (i ? u : { ...u, rules: a.team[0].rules.slice(0, n % 4), item: n < 4 ? null : u.item, moves: [...u.moves.slice(n % 4), ...u.moves.slice(0, n % 4)] })) }, { wins: 1, games: 2 });
            expect(previousRecord(loadHistory(), { ...b, gym: 'g4' }).wins).toBe(1);
            expect(previousRecord(loadHistory(), { ...b, gym: 'g5' })).toBe(null);
            expect(previousRecord(loadHistory(), b).wins).toBe(3);
            store.set(TRIAL_KEY, '[{"wins":9,"games":1},null,3]');
            expect(loadHistory()).toEqual([]);
            store.set(TRIAL_KEY, '{');
            expect(loadHistory()).toEqual([]);
        } finally {
            delete globalThis.localStorage;
        }
    });

    it('Web Worker が使えなければ、画面の側で最後まで進める', () => {
        const queue = [];
        const seen = [];
        let done = null;
        startTrial({ ...setup, games: 2 }, { onProgress: (s) => seen.push(s.games), onDone: (s) => { done = s; }, onError: () => {} },
            { create: () => { throw new Error('なし'); }, schedule: (fn) => queue.push(fn) });
        while (queue.length) queue.shift()();
        expect(seen).toEqual([1, 2]);
        expect(done.games).toBe(2);
    });
});
