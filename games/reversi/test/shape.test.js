import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { analyze, bruteForce, WIN } from '../public/js/engine.js';
import { flipsFor, countStones, hexBoard, HEX_CORNERS } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import definition from '../server/src/game-definition.js';

const two = (level = null) => [0, 1].map(i => ({ name: `P${i}`, isCPU: Boolean(level), cpuLevel: level }));
const create = (settings) => definition.create({ players: two(), settings, firstSeat: 0, random: () => 0.5 });
const playRandom = (game, random, stop = () => false) => {
    while (!game.isOver() && !stop()) {
        const moves = game.moves();
        game.applyCommand(game.current, { type: 'move', sq: moves[Math.floor(random() * moves.length)] });
    }
    return game;
};

describe('重力', () => {
    it('列のいちばん下の空きにだけ置ける', () => {
        const game = new Game(two(), { gravity: true });
        for (const sq of game.moves()) expect(sq + 8 >= 64 || game.board[sq + 8] !== 0).toBe(true);
        expect(game.moves().length).toBeGreaterThan(0);
        const floating = game.board.findIndex((v, sq) => !v && sq < 48 && !game.board[sq + 8]);
        expect(game.applyCommand(0, { type: 'move', sq: floating })).toBe(false);
    });

    it('終わりまで進み、記録から同じ盤になる。浮いた石はできない', () => {
        const game = playRandom(new Game(two(), { gravity: true }), createRandom(3));
        game.board.forEach((v, sq) => { if (v && sq < 56) expect(game.board[sq + 8]).not.toBe(0); });
        expect(Game.replay(two(), game.options, game.commands).board).toEqual(game.board);
        expect(createGameView(game, 0).gravity).toBe(true);
    });
});

describe('六角の盤', () => {
    it('61マスで、まわりの6マスから始め、6方向にだけはさむ', () => {
        const board = hexBoard();
        expect(countStones(board)).toEqual({ black: 3, white: 3, empty: 55 });
        expect(HEX_CORNERS.every(sq => board[sq] === 0)).toBe(true);
        // 右上と左下の向き（正方形の盤の斜めの一方）には、はさまない
        const line = hexBoard().map(v => (v === 3 ? 3 : 0));
        line[4 * 9 + 4] = 2;
        line[3 * 9 + 5] = 1;
        expect(flipsFor(line, 5 * 9 + 3, 1)).toEqual([]);
        line[3 * 9 + 3] = 1;
        expect(flipsFor(line, 5 * 9 + 5, 1)).toEqual([40]);
    });

    it('終わりまで進み、記録から同じ盤になる', () => {
        const game = playRandom(new Game(two(), { hex: true }), createRandom(5));
        expect(game.counts().black + game.counts().white + game.counts().empty).toBe(61);
        expect(Game.replay(two(), game.options, game.commands).board).toEqual(game.board);
        expect(createGameView(game, 1).hex).toBe(true);
    });
});

describe('盤の形の読みと設定', () => {
    it.each([{ gravity: true }, { hex: true }])('読み切りが、枝刈りなしの結果と同じ %o', (options) => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game(two(), options);
            playRandom(game, createRandom(seed), () => game.counts().empty <= 7);
            if (game.isOver()) continue;
            const color = game.seatColor(game.current);
            const best = Math.max(...analyze(game.board, color, { depth: 3, exact: 9, gravity: options.gravity }).scored.map(x => x.score));
            const margin = best > WIN / 2 ? best - WIN : best < -WIN / 2 ? best + WIN : best;
            // + 0：引き分けの -0 と 0 を同じと見なす
            expect(margin + 0).toBe(bruteForce(game.board, color, { gravity: options.gravity }) + 0);
        }
    });

    it.each(['gravity', 'hex'])('CPU どうしの対局が最後まで進む %s', (shape) => {
        for (const level of ['easy', 'normal']) {
            const game = create({ shape, size: '8' });
            game.players.forEach(p => { p.isCPU = true; p.cpuLevel = level; });
            while (!game.isOver()) expect(runCpuStep(game)).toBe(true);
        }
    });

    it('一緒に使えない設定は断る。設定のない保存と部屋は、ふつうの盤', () => {
        expect(() => new Game(two(), { hex: true, size: 6 })).toThrow();
        expect(() => new Game(two(), { gravity: true, hex: true })).toThrow();
        expect(() => new Game(two(), { gravity: true, holes: true })).toThrow();
        const current = definition.settings.defaults();
        expect(() => definition.settings.validate({ shape: 'hex', cards: 'on' }, current)).toThrow();
        expect(create({ shape: 'hex', size: '8' }).options).toEqual({ blackSeat: 0, hex: true });
        expect(create({ size: '8' }).options).toEqual({ blackSeat: 0 });
    });
});
