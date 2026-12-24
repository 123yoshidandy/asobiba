import { describe, it, expect } from 'vitest';
import Game, { GOALS } from '../public/js/game.js';
import { COUNT, NEIGHBORS, MEMBERS } from '../public/js/map.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, snapshot } from './helpers.js';

describe('しまじま合戦のルール', () => {
    it('22の領地がすべてつながっている', () => {
        expect(COUNT).toBe(22);
        const seen = new Set([0]);
        for (const spot of seen) NEIGHBORS[spot].forEach(i => seen.add(i));
        expect(seen.size).toBe(COUNT);
    });

    it('2〜5人に領地を配り、はじめは増兵', () => {
        for (const count of [2, 3, 4, 5]) {
            const game = makeGame(2, count);
            expect(game.players.reduce((n, p) => n + game.countOf(p.id), 0)).toBe(COUNT);
            expect(game.phase).toBe('place');
            expect(game.reserve).toBeGreaterThanOrEqual(3);
            expect(game.goal).toBe(GOALS[count]);
        }
    });

    it('島をそろえると兵が増える', () => {
        const game = makeGame(1, 2);
        game.owner.fill(1);
        expect(game.income(0)).toBe(3);
        MEMBERS[2].forEach(i => { game.owner[i] = 0; });
        expect(game.income(0)).toBe(8);
    });

    it('攻めて取ると進軍し、目標の数で勝ち', () => {
        const game = makeGame(1, 2);
        game.owner.fill(1);
        for (let i = 0; i < 17; i++) game.owner[i] = 0;
        game.armies.fill(1);
        const from = 13;
        const to = NEIGHBORS[from].find(i => game.owner[i] === 1);
        game.armies[from] = 40;
        game.phase = 'attack';
        expect(game.applyCommand(0, { type: 'attack', from, to, all: true })).toBe(true);
        expect(game.phase).toBe('occupy');
        expect(game.applyCommand(0, { type: 'occupy', n: game.pending.max })).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.reason).toBe('goal');
    });

    it('上限の巡で、領地の数で決まる', () => {
        const game = makeGame(3, 2);
        game.round = game.rounds;
        game.turn = 1;
        game.phase = 'move';
        expect(game.applyCommand(1, { type: 'skip' })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('limit');
    });

    it('断った操作は状態を変えない。ビューにシードは入らない', () => {
        const game = makeGame(5, 3);
        const before = snapshot(game);
        const mine = game.owner.indexOf(0);
        for (const bad of [{ type: 'place', to: mine, n: 99 }, { type: 'place', to: mine, n: 1.5 }, { type: 'place', to: game.owner.indexOf(1), n: 1 }, { type: 'endAttack' }, { type: 'skip' }]) {
            expect(game.applyCommand(0, bad)).toBe(false);
        }
        expect(game.applyCommand(1, { type: 'place', to: mine, n: 1 })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(JSON.stringify(createGameView(game, 0))).not.toContain('seed');
    });

    it('知らない勝ち方は、短い', () => {
        expect(new Game([{ name: 'a' }, { name: 'b' }], { seed: 1, rule: 'x' }).options.rule).toBe('short');
    });
});
