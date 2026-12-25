import { describe, it, expect } from 'vitest';
import Game, { ROUNDS } from '../public/js/game.js';
import { CELLS, cellAt, shaded, incomeOf, ringOf, leafOf } from '../public/js/board.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { playMatch } from '../scripts/cpu-match.mjs';

const newGame = (n = 2) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), { seed: 1 });
const setup = (game) => {
    while (game.state.phase === 'setup') game.applyCommand(game.current, game.legalActions()[0]);
    return game;
};

describe('盤と影', () => {
    it('37マスで、まん中の土がいちばん良い', () => {
        expect(CELLS).toHaveLength(37);
        expect(leafOf(cellAt(0, 0))).toBe(4);
        expect(CELLS.filter((_, i) => ringOf(i) === 3)).toHaveLength(18);
    });

    it('影は木の高さの分だけ伸び、高い木には落ちない', () => {
        const trees = Array(37).fill(null);
        trees[cellAt(0, 0)] = { seat: 0, size: 2 };
        trees[cellAt(1, 0)] = { seat: 1, size: 1 };
        trees[cellAt(2, 0)] = { seat: 1, size: 3 };
        expect([...shaded(trees, 0)]).toEqual([cellAt(1, 0)]);
        expect(incomeOf(trees, 0, 2)).toEqual([2, 3]);
        expect(incomeOf(trees, 3, 2)).toEqual([0, 3]);
    });
});

describe('進行', () => {
    it('外周に2本ずつ置いてから、光が入る', () => {
        const game = newGame();
        expect(game.applyCommand(game.current, { type: 'place', cell: cellAt(0, 0) })).toBe(false);
        setup(game);
        expect(game.state.trees.filter(Boolean)).toHaveLength(4);
        expect(game.state.seats.every(s => s.avail[1] === 2)).toBe(true);
        // となりに並べたので、影に入る木がある
        expect(game.state.seats.map(s => s.light)).toEqual(incomeOf(game.state.trees, 0, 2));
        expect(game.state.seats.some(s => s.light > 0)).toBe(true);
    });

    it('育てた駒は仕入れ先に戻り、同じマスは番に1回だけ', () => {
        const game = setup(newGame());
        const seat = game.current;
        game.state.seats[seat].light = 20;
        const { cell } = game.legalActions().find(a => a.type === 'grow');
        game.state.seats[seat].avail[2] = 1;
        game.applyCommand(seat, { type: 'grow', cell });
        expect(game.state.seats[seat].store[1]).toBe(4);
        expect(game.legalActions().some(a => a.cell === cell || a.from === cell)).toBe(false);
    });

    it('大の木を切ると、土に合った点が入る。2人ではまん中も3の山', () => {
        const game = setup(newGame());
        const seat = game.current;
        game.state.seats[seat].light = 4;
        game.state.trees[cellAt(0, 0)] = { seat, size: 3 };
        game.applyCommand(seat, { type: 'collect', cell: cellAt(0, 0) });
        expect(game.state.seats[seat].points).toBe(19);
    });

    it('CPU どうしはどの人数でも18回で終わり、記録から同じ局面になる', () => {
        for (const n of [2, 3, 4]) {
            const game = playMatch({ levels: Array(n).fill('normal'), seed: n });
            expect(game.isOver()).toBe(true);
            expect(game.state.round).toBe(ROUNDS);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
        }
    });

    it('ビューにシードと記録を入れない', () => {
        expect(JSON.stringify(createGameView(newGame(), 0))).not.toMatch(/"seed"|commands/);
    });
});

describe('ヒント', () => {
    it('打てる手を返し、状態は変えない', () => {
        const game = setup(newGame());
        const before = JSON.stringify(game.state);
        const hint = suggest(game, game.current);
        expect(JSON.stringify(game.state)).toBe(before);
        expect(game.applyCommand(game.current, hint)).toBe(true);
    });
});
