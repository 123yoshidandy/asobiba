import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, think, normalizeLevel, CPU_LEVELS, LEVELS, runCpuStep } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { cellsOf, setBoard, newGame } from './helpers.js';

// 盤から、CPU に渡すビュー（手番は朱の席0）を作る
const viewFor = (cells, { forced = -1, current = 0 } = {}) => {
    const game = newGame([true, true], {});
    setBoard(game, cells, { current, forced });
    return createGameView(game, current);
};

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、止まらずに最後まで終わる', () => {
        const pairs = [
            ...Array.from({ length: 5 }, (_, i) => [['easy', 'easy'], i]),
            ...Array.from({ length: 5 }, (_, i) => [['normal', 'normal'], i]),
            [['strong', 'easy'], 1], [['easy', 'strong'], 2], [['strong', 'normal'], 3]
        ];
        pairs.forEach(([levels, seed]) => {
            const { game } = playMatch({ levels, seed });
            expect(game.isOver(), `${levels} ${seed}`).toBe(true);
        });
    }, 120000);

    it('ふつうはやさしいに、つよいはふつうに勝ち越す', () => {
        const a = runMatches({ games: 12, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(9);
        expect(a.winsA).toBeGreaterThan(a.winsB * 3);
        const b = runMatches({ games: 6, a: 'strong', b: 'normal', opening: 2 });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThan(b.winsB);
    }, 180000);
});

describe('手の選び方', () => {
    // 朱が左上と右下の小盤を取っていて、真ん中の小盤の上の段に2つ並べた。真ん中の小盤の右上に打つと、大盤の斜めが揃って勝ち
    const winning = cellsOf({ 0: 'XXX......', 8: 'XXX......', 4: 'XX.O.O...' });

    it('どの強さも、一手でゲームに勝てるなら、その手を選ぶ（やさしいは読むときだけなので除く）', () => {
        const view = viewFor(winning, { forced: 4 });
        ['normal', 'strong'].forEach(level => expect(chooseMove(view, level), level).toBe(4 * 9 + 2));
    });

    it('相手を、小盤を取れる小盤へ送り込まない', () => {
        // 藍は右下の小盤（8）の上の段に2つ並べている。朱は左の小盤（3）に打つ。位置8（右下）に打つと藍が取ってしまうので避ける
        const cells = cellsOf({ 8: 'OO..X....', 3: 'X.....O..' });
        const view = viewFor(cells, { forced: 3 });
        ['normal', 'strong'].forEach(level => {
            const sq = chooseMove(view, level);
            expect(Math.floor(sq / 9), level).toBe(3);
            expect(sq % 9, level).not.toBe(8);
        });
    });

    it('どの強さも、打てる手から選び、同じ局面では同じ手を選ぶ', () => {
        const game = newGame([true, true]);
        for (let i = 0; i < 12 && !game.isOver(); i++) {
            const view = createGameView(game, game.current);
            ['easy', 'normal', 'strong'].forEach(level => {
                const sq = chooseMove(view, level);
                expect(view.moves, `${level} ply ${i}`).toContain(sq);
                expect(chooseMove(view, level)).toBe(sq);
            });
            runCpuStep(game);
        }
        expect(game.commands.length).toBeGreaterThan(5);
    }, 60000);

    it('打てる手がなければ null', () => {
        const game = newGame([true, true]);
        const view = createGameView(game, 0);
        expect(chooseMove({ ...view, moves: [] }, 'normal')).toBe(null);
        expect(decide({ ...view, moves: [] }, 'normal')).toBe(null);
    });

    it('think は、打てる手の全部に点を付ける（ふつう）／勝率と回数を付ける（つよい）', () => {
        const view = viewFor(cellsOf({ 4: 'X...O....' }), { forced: 4 });
        expect(think(view, 'normal').scored.map(m => m.sq).sort((a, b) => a - b)).toEqual([...view.moves].sort((a, b) => a - b));
        const strong = think(view, 'strong').scored;
        expect(strong[0]).toHaveProperty('visits');
        expect(strong[0].score).toBeGreaterThanOrEqual(0);
    });
});

describe('Game との組み合わせ', () => {
    it('CPU の番に runCpuStep で1手ずつ打てる。人の番では打たない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }]);
        expect(runCpuStep(game)).toBe(false);
        game.applyCommand(0, { type: 'place', sq: 40 });
        expect(runCpuStep(game)).toBe(true);
        expect(game.commands).toHaveLength(2);
    });
});
