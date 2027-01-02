import { describe, it, expect } from 'vitest';
import Game, { normalizeTeam } from '../public/js/game.js';
import { SPECIES, SPECIES_IDS } from '../public/js/data.js';
import * as F from '../public/js/factory.js';
import { overLine, milestoneText, readyHtml } from '../public/js/factory-view.js';

const ready = (seed = 3) => F.draft(F.newRun(seed), [0, 1, 2, 3, 4, 5]);
const win = { winner: 0 };
const record = (n) => ({ options: { factory: n }, commands: [] });

describe('バトルファクトリー', () => {
    it('段の表は36種を1回ずつ。候補は各段から同じ数で、同じシードなら同じ', () => {
        expect(F.TIERS.flat().slice().sort()).toEqual([...SPECIES_IDS].sort());
        for (let seed = 1; seed <= 30; seed++) {
            const list = F.candidates(seed);
            expect(new Set(list.map(m => m.id)).size).toBe(12);
            for (const tier of F.TIERS) expect(list.filter(m => tier.includes(m.id)).length).toBe(4);
            expect(F.candidates(seed)).toEqual(list);
        }
    });

    it('借りた6匹と相手は、版3の手持ちとして正しい（持ち物は重ならない）', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const run = ready(seed);
            for (const n of [1, 4, 7, 12]) {
                const setup = F.battleSetup({ ...run, streak: n - 1 }, 'A');
                const game = new Game(setup.players, setup.options);
                expect(game.applyCommand(0, { type: 'team', team: setup.team }), game.lastError).toBe(true);
                expect(game.applyCommand(1, { type: 'team', team: setup.foeTeam }), game.lastError).toBe(true);
            }
        }
        expect(F.opponent(5, 1).team.every(m => m.item === null)).toBe(true);
        expect(F.opponent(5, 1).level).toBe('normal');
        expect(F.opponent(5, 4).ai).toBe('one');
        expect(F.opponent(5, 7).boss).toBe(true);
        expect(F.opponent(5, 7).ai).toBe(null);
    });

    it('段階は1回ずつ進む（二度押しで2回進まない）。負けたら終わり', () => {
        const run = ready();
        expect(F.draft(run, [0, 1, 2, 3, 4, 5])).toBe(null);
        expect(F.swap(run)).toBe(null);
        const playing = F.settle(run, record(1), null);
        expect(playing.phase).toBe('battle');
        expect(F.battleSetup(playing, 'A')).toBe(null);
        const won = F.settle(playing, record(1), win);
        expect([won.phase, won.streak]).toEqual(['swap', 1]);
        expect(F.settle(won, record(1), win)).toBe(null);
        const next = F.swap(won);
        expect(next.phase).toBe('ready');
        expect(F.swap(next)).toBe(null);
        expect(F.settle(next, record(2), { winner: 1 }).phase).toBe('over');
    });

    it('入れ替えても、ポケモンと持ち物は重ならない', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const won = F.settle(ready(seed), record(1), win);
            const foes = F.opponent(won.seed, 1).team;
            foes.forEach((taken, foe) => {
                for (let own = 0; own < 6; own++) {
                    const next = F.swap(won, own, foe);
                    expect(!!next).toBe(F.canSwap(won.team, own, taken));
                    if (next) expect(normalizeTeam(next.team.map(m => ({ ...m, rules: [] })), 3)).toBeTruthy();
                }
            });
        }
    });

    it('入れ替えの相手は、戦ったときの技のまま（おすすめの技を替える前に保存した挑戦も）', () => {
        // gengar がおすすめの組で出る1戦目を探す
        const has = (seed) => F.opponent(seed, 1).team.some(m => m.id === 'gengar' && m.moves.join() === SPECIES.gengar.set.join());
        let seed = 1;
        while (!has(seed)) seed++;
        const at = F.opponent(seed, 1).team.findIndex(m => m.id === 'gengar');
        const old = F.beaten({ seed, streak: 1 })[at].moves;
        expect(old.includes('willowisp') && !old.includes('nastyplot')).toBe(true);
        const fought = F.opponent(seed, 1).team;
        const won = F.settle(ready(seed), { options: { factory: 1 }, commands: [{ seat: 1, command: { type: 'team', team: fought } }] }, win);
        expect(F.beaten(won)[at].moves).toEqual(fought[at].moves);
        expect(F.swap(won).foe).toBe(undefined);
    });

    it('並べ替えは次の相手の前だけ。相手とシードは変わらず、保存も読める', () => {
        const run = ready();
        const next = F.reorder(run, 0, 5);
        expect([next.team[0], next.team[5]]).toEqual([run.team[5], run.team[0]]);
        expect(F.checkRun(next)).toEqual(next);
        const [a, b] = [F.battleSetup(run, 'A'), F.battleSetup(next, 'A')];
        expect([b.options, b.foeTeam]).toEqual([a.options, a.foeTeam]);
        expect(b.team[0].id).toBe(a.team[5].id);
        expect(F.reorder(run, 0, 0)).toBe(null);
        expect(F.reorder(run, 0, 6)).toBe(null);
        for (const phase of ['draft', 'battle', 'swap', 'over']) expect(F.reorder({ ...run, phase }, 0, 1)).toBe(null);
        expect(readyHtml(next, 0).includes('data-pos="0"')).toBe(true);
    });

    it('壊れた保存は捨てる', () => {
        const run = ready();
        expect(F.checkRun(run)).toEqual(run);
        for (const bad of [null, 1, { ...run, phase: 'x' }, { ...run, team: [] }, { ...run, streak: -1 }, { ...run, phase: 'battle', battle: null }]) {
            expect(F.checkRun(bad)).toBe(null);
        }
    });
});

describe('節目と、いちばん続いた挑戦', () => {
    const withStore = (run) => {
        const store = new Map();
        globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
        try {
            run(store);
        } finally {
            delete globalThis.localStorage;
        }
    };

    it('終わった挑戦の手持ちと最後の相手を残す。同じ長さなら新しいほう、短ければ残さない', () => withStore((store) => {
        const over = (seed, streak) => ({ ...ready(seed), phase: 'over', streak });
        F.recordLongest(over(3, 0), true);
        F.recordLongest({ ...ready(3), streak: 2 }, true);
        expect(F.loadLongest()).toBe(null);
        F.recordLongest(over(3, 2), true);
        expect([F.loadLongest().streak, F.loadLongest().foe.n, F.loadLongest().team.length]).toEqual([2, 3, 6]);
        F.recordLongest(over(4, 1), true);
        expect(F.loadLongest().foe.ids).toEqual(F.opponent(3, 3).team.map(m => m.id));
        F.recordLongest(over(4, 2), false);
        expect(F.loadLongest().foe).toBe(null);
        for (const text of ['{', '3', '{"v":1,"streak":"9"}']) {
            store.set(F.LONGEST_KEY, text);
            expect(F.loadLongest()).toBe(null);
        }
        store.set(F.LONGEST_KEY, '{"v":1,"streak":9,"team":[null],"foe":{"n":1}}');
        expect([F.loadLongest().team, F.loadLongest().foe]).toEqual([null, null]);
    }));

    it('終わりの1行は、新記録か、次の節目まで', () => {
        expect(overLine(7, 3)).toBe('新記録。節目の7連勝に届きました');
        expect(overLine(3, 2)).toBe('新記録です');
        expect(overLine(3, 8)).toBe('次の節目の4連勝まで、あと1勝でした');
        expect(overLine(5, undefined)).toBe('次の節目の7連勝まで、あと2勝でした');
        expect(overLine(15, 20)).toBe('すべての節目を越えました');
        expect(milestoneText(7)).toBe('節目 ◆4連勝　◆7連勝　◇14連勝');
    });
});

describe('借りる途中の選びの保存', () => {
    const store = (value) => {
        const data = new Map([[F.RUN_KEY, JSON.stringify(value)]]);
        globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
    };

    it('選びのない古い保存は、そのまま読む', () => {
        store(F.newRun(3));
        expect(F.loadRun()).toEqual(F.newRun(3));
    });

    it('戻ると続きから選べて、借りたあとは残さない', () => {
        store(F.newRun(3));
        F.saveRun({ ...F.loadRun(), picks: [5, 0, 11] });
        const run = F.loadRun();
        expect(run.picks).toEqual([5, 0, 11]);
        const done = F.draft(run, [...run.picks, 1, 2, 3]);
        expect(done.phase).toBe('ready');
        expect('picks' in done).toBe(false);
    });

    it('こわれた選びは捨てて、挑戦は残す', () => {
        for (const picks of ['0', null, [0, 0], [12], [-1], [1.5], [0, 1, 2, 3, 4, 5, 6]]) {
            store({ ...F.newRun(3), picks });
            expect(F.loadRun()).toEqual(F.newRun(3));
        }
    });
});
