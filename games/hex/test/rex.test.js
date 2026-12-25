import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide } from '../public/js/cpu-player.js';
import { safeMoves } from '../public/js/rex.js';
import { unsupported } from '../public/js/turning-judge.js';
import { SIZE, RED, BLUE, cellOf } from '../public/js/rules.js';
import { playMatch } from '../scripts/cpu-match.mjs';
import { players, playSquares, newGame } from './helpers.js';

// 赤が0列目を上から下へ、青は5列目に置く（赤があと1つ置くと、上下がつながる）
const almost = (options) => playSquares(newGame([false, false], options), Array.from({ length: SIZE - 1 }, (_, r) => [cellOf(r, 0), cellOf(r, 5)]).flat());

describe('逆ヘックス', () => {
    it('自分の辺をつないだ方が負け。つないだ道を残す', () => {
        const game = almost({ rex: true });
        expect(game.applyCommand(0, { type: 'place', sq: cellOf(SIZE - 1, 0) })).toBe(true);
        expect([game.isOver(), game.winner]).toEqual([true, 1]);
        expect(game.winLine).toHaveLength(SIZE);
        expect(game.logs.at(-1)).toBe('終わり：P1の勝ち（P0が11個の石で、上下の辺をつないだ）');
        const restored = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(restored.winner).toBe(1);
    });

    it('設定がない対局は、つないだ方の勝ちのまま', () => {
        const game = almost({});
        game.applyCommand(0, { type: 'place', sq: cellOf(SIZE - 1, 0) });
        expect(game.winner).toBe(0);
        expect(createGameView(game, 0).rex).toBe(false);
    });

    it('CPU は、ほかに打てる所があれば、自分の辺がつながるマスに置かない', () => {
        const game = almost({ rex: true });
        const view = createGameView(game, 0);
        const safe = safeMoves(view.board, RED);
        expect(safe).not.toContain(cellOf(SIZE - 1, 0));
        ['easy', 'normal', 'strong'].forEach(level => expect(safe, level).toContain(chooseMove(view, level)));
        expect(safeMoves(view.board, BLUE).length).toBeGreaterThan(0);
    });

    it('どの強さ・盤・スワップでも終局まで進み、つよいはふつうに勝ち越す', () => {
        ['easy', 'normal', 'strong'].forEach((level, i) => {
            const { game } = playMatch({ levels: [level, level], seed: i + 1, rex: true, swap: i === 2, size: 7 });
            expect(game.isOver(), level).toBe(true);
        });
        let wins = 0;
        for (let i = 0; i < 6; i++) {
            const flip = i % 2 === 1;
            const { game } = playMatch({ levels: flip ? ['normal', 'strong'] : ['strong', 'normal'], seed: 1 + (i >> 1), rex: true, size: 7 });
            if (game.players[game.winner].cpuLevel === 'strong') wins++;
        }
        expect(wins).toBeGreaterThanOrEqual(5);
        const triangle = new Game(players([true, true], 'strong'), { rex: true, shape: 'triangle', size: 7 });
        while (!triangle.isOver()) expect(triangle.applyCommand(triangle.current, decide(createGameView(triangle, triangle.current), 'strong'))).toBe(true);
    }, 120000);

    it('見返しの分かれ目は出さず、理由を返す', () => {
        expect(unsupported({ rex: true })).toContain('逆ヘックス');
    });
});
