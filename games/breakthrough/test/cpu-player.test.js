import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS } from '../public/js/cpu-player.js';
import { analyze, evaluate, WIN } from '../public/js/engine.js';
import { ORANGE, VIOLET, startBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith } from './helpers.js';

const viewOf = (board, size, current) => createGameView(gameWith(board, { size, current }), current);

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、6×6・8×8とも、最後まで止まらずに終わる', () => {
        const pairs = [
            ...Array.from({ length: 4 }, (_, i) => [['easy', 'easy'], i, 8]),
            ...Array.from({ length: 4 }, (_, i) => [['normal', 'normal'], i, i % 2 ? 6 : 8]),
            [['strong', 'easy'], 1, 6], [['easy', 'strong'], 2, 6], [['strong', 'normal'], 3, 6], [['strong', 'strong'], 4, 6]
        ];
        pairs.forEach(([levels, seed, size]) => {
            const { game } = playMatch({ levels, seed, size });
            expect(game.isOver(), `${levels} ${seed} ${size}`).toBe(true);
        });
    }, 120000);

    it('ふつうはやさしいに、つよいはふつうに勝ち越す', () => {
        const a = runMatches({ games: 12, a: 'normal', b: 'easy', size: 6 });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(10);
        const b = runMatches({ games: 8, a: 'strong', b: 'normal', size: 6 });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(6);
    }, 180000);
});

describe('手の選び方', () => {
    it('どの強さも、1手で最奥に届くなら、その手を選ぶ', () => {
        const board = boardOf(8, [[1, 3]], [[6, 6], [5, 0], [4, 7]]);
        for (const level of CPU_LEVELS) {
            const move = chooseMove(viewOf(board, 8, 0), level);
            expect(move.from, level).toBe(sq([1, 3]));
            expect(Math.floor(move.to / 8), level).toBe(0);
        }
    });

    it('次の1手で相手が最奥に届くなら、その駒を取る（ふつう・つよい）', () => {
        // 紫が (6,3) にいて、次に下の端（r=7）に届く。橙の (7,2) が取れる
        const board = boardOf(8, [[7, 2], [2, 6]], [[6, 3], [0, 0]]);
        for (const level of ['normal', 'strong']) {
            expect(chooseMove(viewOf(board, 8, 0), level), level).toEqual({ from: sq([7, 2]), to: sq([6, 3]) });
        }
    });

    it('ふつうは、ただで取れる駒をときどき見落とすが、最奥に届く駒は必ず止める', () => {
        const free = viewOf(boardOf(8, [[4, 3], [7, 0]], [[3, 4], [0, 7]]), 8, 0);
        const taken = Array.from({ length: 200 }, (_, ply) => chooseMove({ ...free, ply }, 'normal')).filter(m => m.to === sq([3, 4])).length;
        expect(taken).toBeGreaterThan(50);
        expect(taken).toBeLessThan(190);
        const goal = viewOf(boardOf(8, [[7, 2], [2, 6]], [[6, 3], [0, 0]]), 8, 0);
        for (let ply = 0; ply < 100; ply++) expect(chooseMove({ ...goal, ply }, 'normal'), `${ply}`).toEqual({ from: sq([7, 2]), to: sq([6, 3]) });
    });

    it('駒を取られずに取れる手と、取り返される手を見分ける（つよい）', () => {
        // 橙 (4,3) は、紫 (3,2) を取れるが、取ると (2,1) の紫に取り返される。紫 (3,4) は味方がなく、取っても安全
        const board = boardOf(8, [[4, 3], [7, 0]], [[3, 2], [2, 1], [3, 4], [0, 7]]);
        const move = chooseMove(viewOf(board, 8, 0), 'strong');
        expect(move).toEqual({ from: sq([4, 3]), to: sq([3, 4]) });
    });

    it('やさしいも、必ず動かせる手を返す（局面を変えながら20回）', () => {
        const game = gameWith(startBoard(8), { size: 8 });
        for (let i = 0; i < 20 && !game.isOver(); i++) {
            const view = createGameView(game, game.current);
            const c = decide(view, 'easy');
            expect(view.moves.some(m => m.from === c.from && m.to === c.to)).toBe(true);
            game.applyCommand(game.current, c);
        }
    });
});

describe('評価と読み', () => {
    it('始めの局面は、どちらから見ても同じ評価（左右対称）', () => {
        for (const n of [6, 8]) {
            const b = Int8Array.from(startBoard(n));
            expect(evaluate(b, n, ORANGE) + evaluate(b, n, VIOLET)).toBe(0);
            expect(evaluate(b, n, ORANGE)).toBe(0);
        }
    });

    it('駒が多いほうが有利。進んだ駒も有利', () => {
        const base = Int8Array.from(boardOf(8, [[6, 3], [7, 3]], [[1, 3], [0, 3]]));
        const moreOrange = Int8Array.from(boardOf(8, [[6, 3], [7, 3], [7, 4]], [[1, 3], [0, 3]]));
        expect(evaluate(moreOrange, 8, ORANGE)).toBeGreaterThan(evaluate(base, 8, ORANGE));
        const advanced = Int8Array.from(boardOf(8, [[4, 3], [7, 3]], [[1, 3], [0, 3]]));
        expect(evaluate(advanced, 8, ORANGE)).toBeGreaterThan(evaluate(base, 8, ORANGE));
    });

    it('最奥に届く手の点は勝ちの点。読みは同じ局面で同じ結果（時間に依存しない）', () => {
        const board = boardOf(8, [[1, 3], [5, 5]], [[2, 6], [5, 1]]);
        const a = analyze(board, 8, ORANGE, { depth: 3 });
        const b = analyze(board, 8, ORANGE, { depth: 3 });
        expect(a).toEqual(b);
        expect(Math.max(...a.scored.map(s => s.score))).toBe(WIN);
    });
});
