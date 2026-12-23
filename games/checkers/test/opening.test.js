import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { RED, SIZES, initialBoard, legalMoves, countPieces, piecesPerSide } from '../public/js/rules.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';

const players = (cpu, level = 'normal') => ['A', 'B'].map(name => ({ name, isCPU: cpu, cpuLevel: level }));

describe('ランダムな出だし', () => {
    it('ふつうは記録に入れない。シードが要る', () => {
        expect(new Game(players(false)).board).toEqual(initialBoard(8));
        expect(() => new Game(players(false), { opening: 'random' })).toThrow();
        expect(() => new Game(players(false), { opening: 'x', seed: 1 })).toThrow();
    });

    it.each(SIZES)('%i路：駒の数は同じで、赤の番にすぐ取れる手はない。シードで再現できる', (size) => {
        const seen = new Set();
        for (let seed = 0; seed < 30; seed++) {
            const game = new Game(players(false), { size, opening: 'random', seed });
            expect(countPieces(game.board)).toMatchObject({ red: piecesPerSide(size), white: piecesPerSide(size) });
            expect(game.board).not.toEqual(initialBoard(size));
            expect(legalMoves(game.board, RED)[0].caps).toEqual([]);
            expect(new Game(players(false), { size, opening: 'random', seed }).board).toEqual(game.board);
            seen.add(game.board.join(''));
        }
        expect(seen.size).toBeGreaterThan(15);
    });

    it('CPU どうしで最後まで進み、記録から再現できる。ヒントも指せる手を返す', () => {
        for (const size of SIZES) {
            const game = new Game(players(true, 'normal'), { size, opening: 'random', seed: 8 });
            expect(game.moves().some(m => m.path[0] === suggest(game, 0).path[0])).toBe(true);
            while (!game.isOver()) expect(runCpuStep(game)).toBe(true);
            const again = Game.replay(game.players, game.options, game.commands);
            expect(again.board).toEqual(game.board);
            expect(again.winner).toBe(game.winner);
        }
    });

    it('オンラインの部屋：設定で選び、サーバーの乱数のシードから盤を作る', () => {
        const create = (settings) => definition.create({ players: players(false), firstSeat: 0, settings, random: () => 0.5 });
        expect(create(definition.settings.defaults()).options.seed).toBeUndefined();
        const game = create({ size: '8', rule: 'standard', opening: 'random' });
        expect(game.options).toMatchObject({ opening: 'random', seed: 2 ** 31 });
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).board).toEqual(game.board);
        expect(definition.settings.validate({ opening: 'y' }, {}).opening).toBe('standard');
    });
});
