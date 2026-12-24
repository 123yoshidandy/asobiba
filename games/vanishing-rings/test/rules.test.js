import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createState, legalCommands, step, fullGroups, freeRings, isFree, SIZE } from '../public/js/rules.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a' }, { name: 'b' }];

describe('決まり', () => {
    it('最初の盤は37の輪で、端の輪だけが抜ける', () => {
        const state = createState();
        expect(SIZE).toBe(37);
        expect(freeRings(state).length).toBe(18);
        expect(isFree(state, 18)).toBe(false);
    });

    it('飛べる玉があるときは、飛ぶ手だけになり、飛びこえた玉を取る', () => {
        const state = createState();
        state.marbles[17] = 0;
        state.marbles[18] = 2;
        const legal = legalCommands(state);
        expect(legal.every(c => c.type === 'jump')).toBe(true);
        const move = legal.find(c => c.from === 17 && c.to === 19);
        const { state: after, taken } = step(state, move);
        expect(taken).toEqual([{ at: 18, color: 2 }]);
        expect(after.cap[0]).toEqual([0, 0, 1]);
    });

    it('分かれて埋まった輪の玉は、まとめて取れる', () => {
        const state = createState();
        for (const i of [1, 4, 5]) state.rings[i] = 0;
        state.marbles[0] = 1;
        expect(fullGroups(state)).toEqual([0]);
    });

    it('記録からの再現', () => {
        const { game } = playMatch({ levels: ['normal', 'easy'], seed: 5 });
        const { players: list, options, commands } = game.persist();
        expect(Game.replay(list, options, commands).state).toEqual(game.state);
    });

    it('断る操作は状態を変えない', () => {
        const game = new Game(players);
        const before = structuredClone(game.state);
        expect(game.applyCommand(0, { type: 'place', color: 0, at: 18, remove: 18 })).toBe(false);
        expect(game.state).toEqual(before);
    });
});

describe('CPU と定義', () => {
    it('CPU だけの対局が最後まで進み、ふつうはやさしいに勝ち越す', () => {
        const r = runMatches({ games: 10, a: 'normal', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('知らない集める数は、ふつうの長さになる', () => {
        const game = definition.create({ players: [{ id: 0, name: 'a' }, { id: 1, name: 'b' }], settings: { goal: 'x' }, firstSeat: 0 });
        expect(game.state.goal).toBe('standard');
    });
});
