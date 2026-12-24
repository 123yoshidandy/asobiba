import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { applyMove, initialBoard, RELAY_LIMIT } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true, cpuLevel: 'normal' }, { name: 'b', isCPU: true, cpuLevel: 'normal' }];

describe('コンカク', () => {
    it('最後の1個が種のある穴に入ったら、拾って続ける', () => {
        //           穴 0〜5             ストア  相手の穴 7〜12     ストア
        const board = [2, 0, 1, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0];
        const r = applyMove(board, 0, 0, 'congkak');
        // 0番の2個は 1・2 へ。2番に2個できるので拾って 3・4 へ。4番は空だったので終わり
        expect(r.picks).toEqual([{ after: 2, pit: 2, count: 2 }]);
        expect(r.path).toEqual([1, 2, 3, 4]);
        expect(r.board.reduce((a, b) => a + b, 0)).toBe(9);
    });

    it('1手の長さには上限があり、種の数は変わらない', () => {
        for (const seeds of [3, 4, 5, 7]) {
            let board = initialBoard(7, seeds);
            const r = applyMove(board, 0, 0, 'congkak');
            expect(r.path.length).toBeLessThan(RELAY_LIMIT + 14 * seeds);
            expect(r.board.reduce((a, b) => a + b, 0)).toBe(14 * seeds);
        }
    });

    it('CPU 同士で最後まで進み、記録から再現できる', () => {
        const game = new Game(players, { variant: 'congkak', pits: 7, seeds: 7 });
        let steps = 0;
        while (!game.isOver() && steps++ < 1000) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(saved.options.variant).toBe('congkak');
        expect(Game.replay(saved.players, saved.options, saved.commands).board).toEqual(game.board);
    });

    it('部屋の設定で選べる', () => {
        const settings = definition.settings.validate({ variant: 'congkak', pits: '7', seeds: '7' }, definition.settings.defaults());
        expect(settings).toMatchObject({ variant: 'congkak', pits: '7', seeds: '7' });
        const game = definition.create({ players, settings, firstSeat: 0 });
        expect(game.variant).toBe('congkak');
        expect(game.board.length).toBe(16);
    });
});
