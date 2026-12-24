import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createState, legalCommands, step, countOf, BOARD_CHOICES, COUNT } from '../public/js/rules.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a' }, { name: 'b' }];

describe('決まり', () => {
    it('はじめは角に2個ずつで、穴の盤にも穴の上には石がない', () => {
        for (const board of BOARD_CHOICES) {
            const state = createState(board);
            expect(countOf(state.cells, 1)).toBe(2);
            expect(countOf(state.cells, 2)).toBe(2);
            expect(legalCommands(state).length).toBeGreaterThan(0);
        }
    });

    it('隣へは増え、2マス先へは跳ぶ。まわりの相手の石を染める', () => {
        const state = createState();
        state.cells[9] = 2;
        const clone = step(state, { from: 0, to: 1 });
        expect(clone.state.cells[0]).toBe(1);
        expect(clone.taken).toEqual([9]);
        const jump = step(state, { from: 0, to: 2 });
        expect(jump.state.cells[0]).toBe(0);
        expect(jump.state.cells[9]).toBe(1);
    });

    it('相手が動けなければ、続けて自分の番', () => {
        const state = createState();
        state.cells.fill(1);
        state.cells[0] = 2;
        state.cells[COUNT - 1] = 0;
        state.cells[COUNT - 2] = 0;
        const { state: after } = step(state, { from: COUNT - 3, to: COUNT - 2 });
        expect(after.over).toBe(false);
        expect(after.turn).toBe(1);
    });

    it('記録からの再現', () => {
        const { game } = playMatch({ levels: ['normal', 'easy'], seed: 5 });
        const { players: list, options, commands } = game.persist();
        expect(Game.replay(list, options, commands).state).toEqual(game.state);
    });

    it('断る操作は状態を変えない', () => {
        const game = new Game(players);
        const before = structuredClone(game.state);
        expect(game.applyCommand(0, { type: 'move', from: 0, to: 24 })).toBe(false);
        expect(game.state).toEqual(before);
    });
});

describe('CPU と定義', () => {
    it('CPU だけの対局が最後まで進み、ふつうはやさしいに勝ち越す', () => {
        const r = runMatches({ games: 10, a: 'normal', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('知らない盤の形は、穴なしになる', () => {
        const game = definition.create({ players: [{ id: 0, name: 'a' }, { id: 1, name: 'b' }], settings: { board: 'x' }, firstSeat: 0 });
        expect(game.state.board).toBe('plain');
    });
});
