import { describe, it, expect } from 'vitest';
import { workOf, sumWork, judgeLines } from '../public/js/work.js';
import { runBattle } from '../public/js/battle.js';
import { STAGES } from '../public/js/stages.js';
import { decodeTactic } from '../public/js/codec.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';
import { SOLUTIONS } from './stage-solutions.js';

const total = (lines, key) => lines.reduce((n, w) => n + w[key], 0);

describe('行ごとの働き', () => {
    it.each(STAGES.map((s) => [s.id, s]))('%s：行の合計が、対戦全体の数と一致する', (id, stage) => {
        for (const tactic of [BUILTIN.sample, decodeTactic(SOLUTIONS[id])]) {
            const record = { seed: stage.seeds[0], tactics: [tactic, stage.tactic] };
            const lines = workOf(record, 0);
            const battle = runBattle(record);
            const { stats, counts } = battle.sides[0];
            expect(total(lines, 'spawned')).toBe(stats.spawned);
            expect(total(lines, 'killed')).toBe(stats.killed);
            expect(total(lines, 'reached')).toBe(stats.raids);
            expect(lines.map((w) => w.fired)).toEqual(tactic.rules.map((_, i) => counts[i] ?? 0));
        }
    });

    it('相手の席でも数えられ、使ったお金と戻った費用が合う', () => {
        const record = { seed: 9, tactics: [BUILTIN.sample, BUILTIN.offense] };
        const lines = workOf(record, 1);
        const battle = runBattle(record);
        const { stats, arms, money } = battle.sides[1];
        expect(total(lines, 'spawned')).toBe(stats.spawned);
        expect(total(lines, 'killed')).toBe(stats.killed);
        const income = 1000 + Math.floor(battle.time / 2) * 50;
        expect(income - total(lines, 'spent') + total(lines, 'refund')).toBe(money);
        expect(total(lines, 'spent')).toBeGreaterThanOrEqual(arms.reduce((n, a) => n + a.cost, 0));
    });

    it('何戦かは足し合わせる', () => {
        const stage = STAGES[0];
        const games = stage.seeds.map((seed) => workOf({ seed, tactics: [BUILTIN.sample, stage.tactic] }));
        expect(total(sumWork(games), 'spawned')).toBe(games.reduce((n, g) => n + total(g, 'spawned'), 0));
    });

    it('行の見立て', () => {
        const spawn = { on: true, act: { k: 'spawn' } };
        const rules = [spawn, spawn, spawn, spawn, { on: true, act: { k: 'save' } }, { on: false, act: { k: 'spawn' } }];
        const w = (fired, killed, reached) => ({ fired, killed, reached });
        expect(judgeLines(rules, [w(3, 4, 1), w(2, 1, 0), w(2, 0, 0), w(0, 0, 0), w(9, 0, 0), w(0, 0, 0)]))
            .toEqual(['best', 'ok', 'none', 'idle', 'save', 'off']);
    });
});
