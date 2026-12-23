import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { HOLE, EMPTY, HOLE_COUNT, holeSquares, winningLine, centerPoint } from '../public/js/rules.js';
import { decide, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { players, newGame, at, mv, playMoves } from './helpers.js';

const two = [false, false];

describe('盤の形', () => {
    it('ふつうは記録に入れない。重力と消える石は組み合わせられない', () => {
        expect(newGame().options.field).toBeUndefined();
        expect(newGame(two, { field: 'plain' }).options.field).toBeUndefined();
        expect(() => newGame(two, { field: 'x' })).toThrow();
        expect(() => newGame(two, { field: 'gravity', variant: 'vanish' })).toThrow();
    });

    it('端がつながる：並びは端をまたぐ。1周しても数えすぎない', () => {
        const board = new Array(100).fill(EMPTY);
        [8, 9, 0, 1, 2].forEach(c => { board[at(10, 3, c)] = 1; });
        expect(winningLine(board, 10, at(10, 3, 9))).toBeNull();
        expect(winningLine(board, 10, at(10, 3, 9), { wrap: true })).toHaveLength(5);
        const ring = new Array(100).fill(EMPTY);
        for (let c = 0; c < 10; c++) ring[at(10, 0, c)] = 1;
        expect(new Set(winningLine(ring, 10, 4, { wrap: true })).size).toBe(10);
    });

    it('端がつながる：CPU は端をまたぐ五を作り、止める', () => {
        const game = newGame(two, { field: 'torus' });
        const black = [13, 14, 0, 1].map(c => at(15, 7, c));
        const white = [3, 4, 5].map(c => at(15, 0, c));
        playMoves(game, [black[0], white[0], black[1], white[1], black[2], white[2], black[3]]);
        const view = createGameView(game, game.current);
        expect([at(15, 7, 2), at(15, 7, 12)]).toContain(decide(view, 'normal').sq);
    });

    it('重力：列のいちばん下の空きにだけ置ける。記録から再現できる', () => {
        const game = newGame(two, { field: 'gravity' });
        expect(game.moves()).toHaveLength(15);
        expect(game.applyCommand(0, mv(at(15, 0, 0)))).toBe(false);
        expect(game.applyCommand(0, mv(at(15, 14, 0)))).toBe(true);
        expect(game.moves()).toContain(at(15, 13, 0));
        const again = Game.replay(game.players, game.options, game.commands);
        expect(again.board).toEqual(game.board);
    });

    it('重力：CPU は横の五を作る', () => {
        const game = newGame(two, { field: 'gravity' });
        playMoves(game, [0, 0, 1, 1, 2, 2, 3].map((c, i) => at(15, i % 2 ? 13 : 14, c)));
        game.current = 0;
        expect(decide(createGameView(game, 0), 'normal').sq).toBe(at(15, 14, 4));
    });

    it('穴あき：穴はシードで決まり、点対称で、真ん中は空く。置けない', () => {
        for (const size of [15, 10]) {
            const holes = holeSquares(size, 123);
            expect(holes).toEqual(holeSquares(size, 123));
            expect(holes).toHaveLength(HOLE_COUNT[size]);
            expect(holes).not.toContain(centerPoint(size));
            holes.forEach(sq => expect(holes).toContain(size * size - 1 - sq));
        }
        expect(holeSquares(15, 1)).not.toEqual(holeSquares(15, 2));
        const game = newGame(two, { field: 'holes', seed: 123 });
        const hole = holeSquares(15, 123)[0];
        expect(game.board[hole]).toBe(HOLE);
        expect(game.moves()).not.toContain(hole);
        expect(game.applyCommand(0, mv(hole))).toBe(false);
        expect(game.lastError).toBe('そこは穴です');
        expect(winningLine(game.board, 15, hole)).toBeNull();
    });

    it.each(['torus', 'gravity', 'holes'])('%s：CPU どうしで最後まで進み、記録から再現できる', (field) => {
        for (const [level, size, variant] of [['normal', 10, 'standard'], ['easy', 15, 'standard'], ['normal', 10, 'misere'], ['strong', 10, 'standard']]) {
            const game = new Game(players([true, true], level), { size, seed: 5, field, variant, swap: true });
            while (!game.isOver()) expect(runCpuStep(game)).toBe(true);
            const again = Game.replay(game.players, game.options, game.commands);
            expect(again.board).toEqual(game.board);
            expect(again.result).toEqual(game.result);
        }
    });

    it('ヒントは置ける点を返す', () => {
        for (const field of ['torus', 'gravity', 'holes']) {
            const game = newGame(two, { field, seed: 9 });
            expect(game.moves()).toContain(suggest(game, 0).sq);
        }
    });

    it('オンラインの部屋の設定：知らない形は ふつう。重力と消える石は後から選んだ方を残す', () => {
        const { validate } = definition.settings;
        expect(validate({ field: 'torus' }, {}).field).toBe('torus');
        expect(validate({ field: 'x' }, {}).field).toBe('plain');
        expect(validate({ field: 'gravity' }, { variant: 'vanish' })).toMatchObject({ field: 'gravity', variant: 'standard' });
        expect(validate({ variant: 'vanish' }, { field: 'gravity' })).toMatchObject({ field: 'plain', variant: 'vanish' });
        const game = definition.create({ players: players([false, false]), settings: { size: '10', field: 'holes' }, random: () => 0.5, now: 0 });
        expect(game.field).toBe('holes');
        expect(game.board.filter(c => c === HOLE)).toHaveLength(HOLE_COUNT[10]);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).board).toEqual(game.board);
    });
});
