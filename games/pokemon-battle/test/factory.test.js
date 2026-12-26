import { describe, it, expect } from 'vitest';
import Game, { normalizeTeam } from '../public/js/game.js';
import { SPECIES_IDS } from '../public/js/data.js';
import * as F from '../public/js/factory.js';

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

    it('壊れた保存は捨てる', () => {
        const run = ready();
        expect(F.checkRun(run)).toEqual(run);
        for (const bad of [null, 1, { ...run, phase: 'x' }, { ...run, team: [] }, { ...run, streak: -1 }, { ...run, phase: 'battle', battle: null }]) {
            expect(F.checkRun(bad)).toBe(null);
        }
    });
});
