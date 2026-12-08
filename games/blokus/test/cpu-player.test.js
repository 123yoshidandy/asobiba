import { describe, it, expect } from 'vitest';
import { runMatches } from '../scripts/cpu-match.mjs';
import Game, { PIECES, SIZE, placedCells } from '../public/js/game.js';
import { chooseCommand, runCpuStep, normalizeLevel, rolloutSquares } from '../public/js/cpu-player.js';

describe('CPU', () => {
    it('CPU どうしの試合が、人数・強さ・シードを変えても止まらない', () => {
        for (const levels of [['easy', 'easy'], ['strong', 'easy'], ['easy', 'normal', 'easy'], ['easy', 'easy', 'easy', 'normal']]) {
            const r = runMatches({ games: 2, levels, seedBase: 20 });
            expect(r.stuck, levels.join()).toBe(0);
            expect(r.finished).toBe(2);
        }
    }, 120000);

    it('normalizeLevel：古い名前を3つへ読み替える', () => {
        for (const [id, want] of [['easy', 'easy'], ['practice', 'easy'], ['novice', 'easy'], ['見習い', 'easy'], ['normal', 'normal'], ['strong', 'strong'], ['hard', 'strong'], ['expert', 'strong'], ['master', 'strong'], [undefined, 'normal'], ['x', 'normal']]) {
            expect(normalizeLevel(id)).toBe(want);
        }
    });

    it('ふつうは、やさしいに大きく勝ち越す', () => {
        const r = runMatches({ games: 6, levels: ['normal', 'easy'], seedBase: 300 });
        expect(r.wins[0]).toBeGreaterThanOrEqual(5);
    }, 120000);

    // 終盤の場面（2人で、ふつう同士を途中まで進める）で、つよいの手は、そのあとに置けるマスの数がふつうの手より少なくない
    it('つよいは、終盤に置けるマスを多く残す手を選ぶ（ふつう以上）', () => {
        const squaresAfter = (game, color, command) => {
            const board = [...game.board];
            placedCells(command.piece, command.orient, command.x, command.y).forEach(([x, y]) => { board[y * SIZE + x] = color; });
            const rest = game.colors[color].pieces.filter(p => p !== command.piece);
            return PIECES[command.piece].size + rolloutSquares(board, color, rest);
        };
        let strongSum = 0;
        let normalSum = 0;
        for (const seed of [11, 12, 13, 14]) {
            const game = new Game([{ name: 'A', isCPU: true, cpuLevel: 'normal' }, { name: 'B', isCPU: true, cpuLevel: 'normal' }], { seed });
            for (let i = 0; i < 400 && !game.isOver() && game.colors[game.current].pieces.length > 9; i++) runCpuStep(game);
            const seat = game.actors()[0];
            const color = game.current;
            strongSum += squaresAfter(game, color, chooseCommand(game, seat, 'strong'));
            normalSum += squaresAfter(game, color, chooseCommand(game, seat, 'normal'));
        }
        expect(strongSum).toBeGreaterThanOrEqual(normalSum);
    }, 120000);

    it('基本の得点法でも最後まで進む', () => {
        const r = runMatches({ games: 3, levels: ['easy', 'easy', 'easy'], seedBase: 5, scoring: 'basic' });
        expect(r.finished).toBe(3);
    });
});
