import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { HOLE, BLACK, WHITE, HOLE_COUNT, SIZES, legalMoves, countStones, flipsFor, initialBoard } from '../public/js/rules.js';
import { analyze } from '../public/js/engine.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';

const players = (cpu, level = 'normal') => ['A', 'B'].map(name => ({ name, isCPU: cpu, cpuLevel: level }));
const make = (options) => new Game(players(false), options);
const holesOf = (board) => board.flatMap((s, sq) => (s === HOLE ? [sq] : []));

describe('最初の配置のランダムと穴あき', () => {
    it('ふつうはシードも記録に入れない。古い記録はそのまま読める', () => {
        expect(make({}).options).toEqual({});
        expect(make({ holes: false, opening: 'standard', seed: 5 }).options).toEqual({});
        expect(make({}).board).toEqual(initialBoard(8));
        expect(() => make({ opening: 'x' })).toThrow();
        expect(() => make({ holes: 'on' })).toThrow();
    });

    it.each(SIZES)('%i路：配置は黒も白も4か所以上置ける。穴は点対称で数が決まる', (size) => {
        const seen = new Set();
        for (let seed = 0; seed < 30; seed++) {
            const { board } = make({ size, opening: 'random', holes: true, seed });
            expect(countStones(board)).toMatchObject({ black: 2, white: 2, empty: size * size - 4 - HOLE_COUNT[size] });
            board.forEach((s, sq) => expect(board[size * size - 1 - sq] === HOLE).toBe(s === HOLE));
            const open = make({ size, opening: 'random', seed }).board;
            expect(legalMoves(open, BLACK).length).toBeGreaterThanOrEqual(4);
            expect(legalMoves(open, WHITE).length).toBeGreaterThanOrEqual(4);
            expect(make({ size, opening: 'random', holes: true, seed }).board).toEqual(board);
            seen.add(board.join(''));
        }
        expect(seen.size).toBeGreaterThan(20);
    });

    it('穴は、はさむ並びを切る。CPU の読みも穴に置かない', () => {
        const board = Array(64).fill(0);
        board[0] = BLACK;
        board[1] = WHITE;
        board[2] = HOLE;
        expect(flipsFor(board, 2, BLACK)).toEqual([]);
        expect(analyze(board, BLACK, { depth: 2, exact: 0 }).scored).toEqual([]);
        const holed = make({ holes: true, seed: 3 });
        const holes = holesOf(holed.board);
        analyze(holed.board, BLACK, { depth: 3, exact: 0 }).scored.forEach(({ sq }) => expect(holes).not.toContain(sq));
        expect(holed.applyCommand(0, { type: 'move', sq: holes[0] })).toBe(false);
        expect(holed.moves()).toContain(suggest(holed, 0).sq);
    });

    it('CPU どうしで最後まで進み、記録から再現できる', () => {
        for (const size of SIZES) {
            for (const level of ['easy', 'normal']) {
                const game = new Game(players(true, level), { size, opening: 'random', holes: true, seed: 11 });
                const holes = holesOf(game.board);
                while (!game.isOver()) expect(runCpuStep(game)).toBe(true);
                expect(holesOf(game.board)).toEqual(holes);
                const again = Game.replay(game.players, game.options, game.commands);
                expect(again.board).toEqual(game.board);
                expect(again.winner).toBe(game.winner);
            }
        }
    });

    it('オンラインの部屋：設定で選び、サーバーの乱数のシードから盤を作る', () => {
        const create = (settings) => definition.create({ players: players(false), firstSeat: 0, settings, random: () => 0.25 });
        expect(create(definition.settings.defaults()).options.seed).toBeUndefined();
        const game = create({ size: '8', rule: 'normal', holes: 'on', opening: 'random' });
        expect(game.options).toMatchObject({ holes: true, opening: 'random', seed: 2 ** 30 });
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).board).toEqual(game.board);
        expect(definition.settings.validate({ holes: 'x', opening: 'y' }, {})).toMatchObject({ holes: 'off', opening: 'standard' });
    });
});
