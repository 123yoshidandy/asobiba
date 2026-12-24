import { describe, expect, it } from 'vitest';
import { applyCommand, canMove, createGame, dirsOf, replay, slide, LEVEL_IDS, WALL } from '../public/js/game.js';
import { suggest } from '../public/js/hint.js';
import { statsKey } from '../public/js/stats.js';

describe('壁のある盤・六角の盤', () => {
    it('壁を越えて滑らず、合体もしない', () => {
        const board = [2, WALL, 0, 2, ...new Array(12).fill(0)];
        expect(slide(board, 4, 'left', 'wall').board.slice(0, 4)).toEqual([2, WALL, 2, 0]);
    });

    it('六角の盤は、マスの数と向きが合っている', () => {
        const game = createGame({ seed: 1, level: 'normal', variant: 'hex' });
        expect(game.board.filter(v => v !== WALL)).toHaveLength(19);
        expect(dirsOf('hex')).toHaveLength(6);
        expect(applyCommand(game, { type: 'move', dir: 'up' }).ok).toBe(false);
    });

    for (const variant of ['hex', 'wall']) {
        for (const level of LEVEL_IDS) {
            it(`${variant}・${level}：ヒントの手で最後まで進み、記録から再現できる`, () => {
                const game = createGame({ seed: 7, level, variant });
                for (let n = 0; n < 150 && !game.over; n++) {
                    const { dir } = suggest(game, { depth: 1 });
                    expect(applyCommand(game, { type: 'move', dir }).ok).toBe(true);
                }
                if (game.over) expect(canMove(game.board, game.size, variant)).toBe(false);
                expect(replay({ seed: 7, level, variant, commands: game.commands }).board).toEqual(game.board);
            });
        }
    }

    it('記録は、遊び方ごとに分ける', () => {
        expect(statsKey('normal', 'classic')).toBe('normal');
        expect(statsKey('normal', 'hex')).toBe('hex-normal');
        expect(statsKey('normal', 'wall')).toBe('wall-normal');
    });
});
