import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { RED, SIZES, SHAPES, geometry, emptyBoard, winPath, legalMoves } from '../public/js/rules.js';
import { players, newGame, playSquares } from './helpers.js';

describe('盤の大きさと形', () => {
    it('マスの数で形が決まる（どの組み合わせも違う数）', () => {
        const counts = SHAPES.flatMap(shape => SIZES.map(size => geometry(size, shape).cells));
        expect(new Set(counts).size).toBe(counts.length);
    });

    it('三角の盤は、3つの辺すべてをつないだら勝ち', () => {
        const geo = geometry(7, 'triangle');
        const board = emptyBoard(7, 'triangle');
        for (let c = 0; c < 7; c++) board[geo.index(6, c)] = RED;
        expect(winPath(board, RED)).not.toBeNull();   // 下の段を埋めると、両端の角で左右の辺にも接する
        board[geo.index(6, 0)] = 0;
        expect(winPath(board, RED)).toBeNull();
    });

    it('三角の盤で埋め尽くすと、どちらかが勝つ。記録から同じ状態になる', () => {
        const game = newGame([false, false], { shape: 'triangle', size: 7 });
        playSquares(game, []);
        while (!game.isOver()) game.applyCommand(game.current, { type: 'place', sq: legalMoves(game.board)[0] });
        expect(game.winner).not.toBeNull();
        const { players: list, options, commands } = game.persist();
        expect(Game.replay(list, options, commands).winner).toBe(game.winner);
    });

    for (const [size, shape] of [[7, 'rhombus'], [13, 'rhombus'], [9, 'triangle']]) {
        it(`CPU の3つの強さで最後まで進む（${shape} ${size}）`, () => {
            const game = new Game(players([true, true]), { size, shape });
            const levels = ['easy', 'normal', 'strong'];
            let n = 0;
            while (!game.isOver() && n < 200) {
                game.players[game.current].cpuLevel = levels[n++ % 3];
                expect(runCpuStep(game)).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        });
    }

    it('部屋の設定がないときは、11 のひし形', () => {
        const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0 });
        expect(create(undefined).board.length).toBe(121);
        expect(create({ size: '9', shape: 'triangle' }).board.length).toBe(45);
        expect(createGameView(create({ size: '13' }), 0).board.length).toBe(169);
    });
});
