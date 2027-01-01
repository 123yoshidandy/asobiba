import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, runCpuStep, normalizeLevel, CPU_LEVELS, randomMove } from '../public/js/cpu-player.js';
import { geom, evaluate, analyze, encodeMove, decodeMove, toBoard, WIN } from '../public/js/engine.js';
import { initialBoard, legalMoves, moveError, RED, WHITE } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, newGame, playRandom } from './helpers.js';
import { createHash } from 'node:crypto';

const viewOf = (board, n, current = 0) => ({ board, size: n, current, firstSeat: 0, ply: board.filter(Boolean).length });

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });
});

describe('読みの部品', () => {
    it('手の符号化は、元に戻せる', () => {
        expect(decodeMove(encodeMove(17, 52, 3, 100))).toEqual({ from: 17, to: 52, arrow: 3 });
        expect(decodeMove(encodeMove(60, 3, 63, 64), 64)).toEqual({ from: 60, to: 3, arrow: 63 });
    });

    it('評価：最初の局面は、先に打つ側が少し有利で、朱と白の見方が対称', () => {
        for (const n of [8, 10]) {
            const g = geom(n);
            const board = toBoard(initialBoard(n));
            const red = evaluate(g, board, RED, RED);
            const white = evaluate(g, board, WHITE, WHITE);
            expect(red).toBeCloseTo(white, 6);
            expect(red).toBeGreaterThan(evaluate(g, board, RED, WHITE));
        }
    });

    it('評価：動かせる女王がない側は負け', () => {
        const n = 6;
        const g = geom(n);
        const board = toBoard(boardOf(n, [sq(3, 3, n)], [sq(0, 0, n)], [sq(0, 1, n), sq(1, 0, n), sq(1, 1, n)]));
        expect(evaluate(g, board, WHITE, WHITE)).toBe(-WIN);
        expect(evaluate(g, board, RED, WHITE)).toBe(WIN);
        // 次に打つのが白でなければ、まだ負けではない（朱が動けば、白は閉じ込められている）
        expect(Math.abs(evaluate(g, board, RED, RED))).toBeLessThan(WIN / 2);
    });

    it('領域：女王が広い場所に出ている側のほうが高い', () => {
        const n = 8;
        const g = geom(n);
        // 朱は中央、白は角で、矢にかこまれている
        const board = toBoard(boardOf(n, [sq(3, 3, n)], [sq(0, 0, n)], [sq(0, 2, n), sq(1, 2, n), sq(2, 2, n), sq(2, 1, n), sq(2, 0, n)]));
        expect(evaluate(g, board, RED, WHITE)).toBeGreaterThan(20);
        expect(evaluate(g, board, WHITE, RED)).toBeLessThan(-20);
    });

    it('analyze は、評価の高い順の手を返し、手はすべて正しい', () => {
        const n = 8;
        const board = initialBoard(n);
        const { scored } = analyze(board, n, RED, { depth: 2, rootQueens: 6, rootLimit: 4, widths: { 1: 4 }, queens: { 1: 4 } });
        expect(scored.length).toBeGreaterThan(0);
        scored.forEach(m => expect(moveError(board, n, RED, m.from, m.to, m.arrow)).toBe(null));
        for (let i = 1; i < scored.length; i++) expect(scored[i - 1].score).toBeGreaterThanOrEqual(scored[i].score);
    });

    it('末端の打ち切りがあっても、一番よい手の評価は、全部の返しを読んだときと同じ', () => {
        const n = 8;
        const board = initialBoard(n);
        const opt = { depth: 2, rootQueens: 4, rootLimit: 6, queens: { 1: 4 } };
        // 返しを1手読み（打ち切りなし）で全部読み、一番悪くされた値を、手ごとに求める
        const roots = analyze(board, n, RED, { ...opt, depth: 1 }).scored.slice(0, opt.rootLimit);
        const values = roots.map(({ from, to, arrow }) => {
            const next = Array.from(board);
            next[from] = 0;
            next[to] = RED;
            next[arrow] = 3;
            return -analyze(next, n, WHITE, { depth: 1, rootQueens: 4 }).scored[0].score;
        });
        expect(analyze(board, n, RED, opt).scored[0].score).toBe(Math.max(...values));
    });
});

describe('手の選び方', () => {
    it('どの強さも、正しい手を返す（序盤・中盤）', () => {
        for (const size of [8, 10]) {
            const game = playRandom(newGame([false, false], { size }), 11, 14);
            const view = createGameView(game, game.current);
            for (const level of CPU_LEVELS) {
                const m = chooseMove(view, level);
                expect(moveError(game.board, size, game.seatColor(game.current), m.from, m.to, m.arrow), `${size} ${level}`).toBe(null);
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（乱数は局面から作る）', () => {
        const game = playRandom(newGame([false, false], { size: 8 }), 5, 6);
        const view = createGameView(game, game.current);
        for (const level of CPU_LEVELS) expect(chooseMove(view, level)).toEqual(chooseMove(view, level));
    });

    it('1手で相手を閉じ込められるなら、つよいとふつうは必ずそうする', () => {
        const n = 8;
        // 白は角の1つだけ。まわりの3マスのうち、2つは矢。朱の女王を (3,0) へ動かして、(1,0) へ矢を撃てば勝ち
        const game = newGame([false, false], { size: n });
        game.board = boardOf(n, [sq(4, 0, n), sq(7, 7, n)], [sq(0, 0, n)], [sq(0, 1, n), sq(1, 1, n)]);
        for (const level of ['normal', 'strong']) {
            const copy = Game.replay(game.players, game.options, []);
            copy.board = [...game.board];
            const command = decide(createGameView(copy, 0), level);
            expect(copy.applyCommand(0, command), level).toBe(true);
            expect(copy.isOver(), level).toBe(true);
            expect(copy.winner).toBe(0);
        }
    });

    it('つよいは、閉じ込められそうな角から、広い場所へ出る', () => {
        const n = 8;
        // 朱の女王は角に1つで、まわりの2マスは矢。白の女王は盤の中ほどにいる
        const board = boardOf(n, [sq(0, 0, n)], [sq(3, 3, n)], [sq(0, 1, n), sq(1, 1, n)]);
        const m = chooseMove(viewOf(board, n, 0), 'strong');
        expect(m.from).toBe(sq(0, 0, n));
        const game = newGame([false, false], { size: n });
        game.board = board;
        expect(game.applyCommand(0, { type: 'move', ...m })).toBe(true);
        expect(game.isOver()).toBe(false);
    });
});

describe('CPU どうしの試合', () => {
    it('やさしい・ふつう・つよいの組み合わせが、止まらずに終わる', () => {
        for (const [a, b] of [['easy', 'easy'], ['normal', 'easy'], ['strong', 'normal']]) {
            const { game } = playMatch({ levels: [a, b], seed: 3, size: 8 });
            expect(game.isOver(), `${a} 対 ${b}`).toBe(true);
            expect([0, 1]).toContain(game.winner);
        }
    });

    it('runCpuStep は、CPU の番でなければ何もしない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b', isCPU: true }], { size: 8 });
        expect(runCpuStep(game)).toBe(false);
        game.applyCommand(0, { type: 'move', ...randomMove(createGameView(game, 0), createRandom(1)) });
        expect(runCpuStep(game)).toBe(true);
        expect(game.commands).toHaveLength(2);
    });

    it('ふつうは やさしい に、つよいは ふつう に勝ち越す（8×8、席を入れ替えて、決まった乱数で）', () => {
        const normalVsEasy = runMatches({ games: 8, a: 'normal', b: 'easy', size: 8 });
        expect(normalVsEasy.stuck).toBe(0);
        expect(normalVsEasy.winsA).toBeGreaterThan(normalVsEasy.winsB);
        const strongVsNormal = runMatches({ games: 8, a: 'strong', b: 'normal', size: 8 });
        expect(strongVsNormal.stuck).toBe(0);
        expect(strongVsNormal.winsA).toBeGreaterThan(strongVsNormal.winsB);
    }, 120000);
});

describe('無作為の手', () => {
    it('動かせる女王の、動き先と矢の先を、正しく選ぶ', () => {
        const n = 8;
        const board = initialBoard(n);
        const random = createRandom(9);
        for (let i = 0; i < 50; i++) {
            const m = randomMove(viewOf(board, n, 0), random);
            expect(legalMoves(board, n, RED).some(x => x.from === m.from && x.to === m.to && x.arrow === m.arrow)).toBe(true);
        }
    });
});

describe('読みの結果の固定', () => {
    it('決まった局面の手の点と評価した回数が変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        for (const size of [8, 10]) {
            const board = [...initialBoard(size)];
            for (let ply = 0; ply < 24; ply++) {
                const color = 1 + (ply % 2);
                const { scored, evals } = analyze(board, size, color, { depth: ply % 6 === 5 ? 3 : 1, rootQueens: 4, rootLimit: 4, widths: { 2: 3 }, queens: { 2: 3, 1: 3 } });
                if (!scored.length) break;
                hash.update(JSON.stringify([scored.slice(0, 20), evals]));
                const move = scored[(ply * 7) % scored.length];
                board[move.from] = 0;
                board[move.to] = color;
                board[move.arrow] = 3;
            }
        }
        expect(hash.digest('hex')).toBe('191a7ef365df32e7f18d50265982a4810b993368');
    });
});
