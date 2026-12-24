import { describe, it, expect } from 'vitest';
import Game, { openings, pushBoard, opposite, lineOf, reachable, treasuresEach } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('決まり', () => {
    it('盤の49枚と余り板1枚。宝は24種が1枚ずつ', () => {
        const game = makeGame(1);
        const tiles = [...game.board, game.spare];
        expect(tiles.length).toBe(50);
        expect(tiles.map((t) => t.treasure).filter((t) => t !== null).sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    });

    it('向きを回すと、開く向きが時計回りにずれる', () => {
        expect(openings({ shape: 'I', rot: 0 })).toBe(5);
        expect(openings({ shape: 'I', rot: 1 })).toBe(10);
        expect(openings({ shape: 'L', rot: 3 })).toBe(9);
    });

    it('押すと列がずれ、端のこまは反対側へ移る。押し戻すと元に戻る', () => {
        const game = makeGame(2);
        const line = lineOf(0);
        const pushed = pushBoard(game.board, game.spare, [line[6], line[2]], 0, game.spare.rot);
        expect(pushed.pawns).toEqual([line[0], line[3]]);
        expect(pushed.spare).toBe(game.board[line[6]]);
        const back = pushBoard(pushed.board, pushed.spare, pushed.pawns, opposite(0), pushed.spare.rot);
        expect(back.board).toEqual(game.board);
    });

    it('直前の手は押し戻せない', () => {
        const game = makeGame(3);
        const seat = game.turn;
        const stay = (slot) => {
            const pawns = pushBoard(game.board, game.spare, game.players.map((p) => p.pos), slot, 0).pawns;
            return { type: 'turn', slot, rot: 0, to: pawns[game.turn] };
        };
        expect(game.applyCommand(seat, stay(0))).toBe(true);
        expect(game.openSlots()).not.toContain(opposite(0));
        expect(game.applyCommand(game.turn, stay(opposite(0)))).toBe(false);
        expect(game.applyCommand(game.turn, stay(0))).toBe(true);
    });

    it('行けないマスは断る', () => {
        const game = makeGame(4);
        const state = pushBoard(game.board, game.spare, game.players.map((p) => p.pos), 1, 0);
        const cells = reachable(state.board, state.pawns[game.turn]);
        const far = Array.from({ length: 49 }, (_, i) => i).find((i) => !cells.includes(i));
        expect(game.applyCommand(game.turn, { type: 'turn', slot: 1, rot: 0, to: far })).toBe(false);
        expect(game.turns).toBe(0);
    });

    it('宝の数は、人数で配れる分まで', () => {
        expect([treasuresEach('all', 2), treasuresEach('all', 4), treasuresEach('normal', 4), treasuresEach('short', 3)]).toEqual([12, 6, 6, 3]);
    });

    it('CPU だけで最後まで進み、記録から同じ局面になる', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = makeGame(seed, { treasures: 'short' }, 2 + (seed % 3));
            game.players.forEach((p) => { p.isCPU = true; });
            for (let i = 0; i < 500 && !game.isOver(); i++) expect(runCpuStep(game, seed % 2 ? PROFILES.easy : PROFILES.normal), game.lastError).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            const again = Game.replay(players, options, commands);
            expect(again.board).toEqual(game.board);
            expect(again.winners).toEqual(game.winners);
        }
    });

    it('ほかの人のねらいと先の宝だけが違う卓は、ビューに差がない', () => {
        const a = makeGame(5, {}, 3);
        const b = makeGame(5, {}, 3);
        b.players[1].goals = [...b.players[1].goals].reverse();
        b.players[0].goals = [b.players[0].goals[0], ...b.players[0].goals.slice(1).reverse()];
        for (const seat of [0, 2, null]) expect(createGameView(b, seat)).toEqual(createGameView(a, seat));
        expect(createGameView(a, 1).target).toBe(a.players[1].goals[0]);
    });
});
