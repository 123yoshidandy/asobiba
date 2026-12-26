import { describe, it, expect } from 'vitest';
import { compareEntries, compareGames, runCompare, runTrial, trialGames, isLuck } from '../public/js/trial.js';
import { compareRowsHtml } from '../public/js/trial-view.js';
import { foeHtml } from '../public/js/gym-view.js';
import { recordHtml } from '../public/js/record-view.js';
import { defaultTeam } from '../public/js/team.js';

const other = () => [...defaultTeam()].reverse();
const run = (steps) => {
    for (;;) {
        const { value, done } = steps.next();
        if (done) return value;
    }
};

describe('控えとまとめて比べる', () => {
    it('中身の違う控えだけを数え、試合数は全部で「試す」の2倍まで', () => {
        const ruled = defaultTeam().map(t => ({ ...t, rules: [] }));
        expect(compareEntries(defaultTeam(), [defaultTeam(), null, other()], 'tactics').map(e => e.at)).toEqual([null, 2]);
        expect(compareEntries(defaultTeam(), [ruled], 'tactics').length).toBe(2);
        expect(compareEntries(defaultTeam(), [ruled], 'strong').length).toBe(1);
        for (const gym of ['g1', 'champion']) {
            const one = trialGames('tactics', 'normal', gym);
            for (let count = 2; count <= 4; count++) {
                const games = compareGames(count, 'tactics', 'normal', gym);
                expect(games % 2 === 0 && games <= one && games * count <= one * 2).toBe(true);
            }
        }
    });

    it('同じシードで試すので、1つずつ試したときと同じ結果になる', () => {
        const setup = { control: 'tactics', level: 'normal', gym: 'g1', games: 4 };
        const rows = run(runCompare({ ...setup, teams: [defaultTeam(), other()] }));
        expect(rows).toEqual([run(runTrial({ ...setup, team: defaultTeam() })), run(runTrial({ ...setup, team: other() }))]);
    });

    it('高い順に並べ、差が言えないときはそう出す。今の編成には入れ替えのボタンがない', () => {
        const entries = [{ at: null, team: defaultTeam() }, { at: 1, team: other() }];
        const close = compareRowsHtml({ entries, rows: [{ wins: 25, games: 50 }, { wins: 28, games: 50 }], gym: 'g1', done: true, running: false });
        expect(close.includes('差があるとは言えません') && close.indexOf('控え2　56%') < close.indexOf('今の編成　50%')).toBe(true);
        expect(close.match(/data-swap/g).length).toBe(1);
        const far = compareRowsHtml({ entries, rows: [{ wins: 45, games: 50 }, { wins: 10, games: 50 }], gym: 'g1', done: true, running: false });
        expect(far.includes('今の編成が、ほかより勝ちやすい')).toBe(true);
        expect(isLuck({ wins: 30, games: 50 }, { wins: 20, games: 50 }, 1.96)).toBe(false);
        expect(isLuck({ wins: 30, games: 50 }, { wins: 20, games: 50 }, 2.39)).toBe(true);
    });
});

describe('同じ中身の勝った編成は1つにする', () => {
    it('紹介と記録', () => {
        const same = foeHtml('g1', {}, [], [], null, { win: defaultTeam(), bind: defaultTeam() });
        expect(same.match(/data-use/g).length).toBe(1);
        expect(same.includes('勝った編成を使う（しばり勝ち）')).toBe(true);
        expect(foeHtml('g1', {}, [], [], null, { win: defaultTeam(), bind: other() }).match(/data-use/g).length).toBe(2);
        const record = (bind) => recordHtml({ progress: { g1: 1 }, solved: new Set(), best: 0, wins: { g1: defaultTeam() }, bindTeams: { g1: bind } });
        expect(record(defaultTeam()).match(/data-use/g).length).toBe(1);
        expect(record(other()).match(/data-use/g).length).toBe(2);
    });
});
