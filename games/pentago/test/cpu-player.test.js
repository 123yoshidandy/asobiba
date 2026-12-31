import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS } from '../public/js/cpu-player.js';
import { analyze, analyzeXl, evaluate, applyMove, encodeMove, decodeMove, WIN, toBoard } from '../public/js/engine.js';
import { rotated, legalMoves, fiveMask, BLACK, WHITE } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf } from './helpers.js';
import { createHash } from 'node:crypto';

const viewOf = (board, current = 0) => ({ board, current, firstSeat: 0, ply: board.filter(Boolean).length, moves: legalMoves(board) });

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });
});

describe('読みの部品', () => {
    it('applyMove は rules.js の「置く→回す」と同じ盤を作る', () => {
        const board = boardOf([0, 4, 9, 20], [7, 14, 25]);
        for (const sq of [1, 8, 30]) {
            for (const quad of [0, 1, 2, 3]) {
                for (const dir of ['cw', 'ccw']) {
                    const expected = [...board];
                    expected[sq] = WHITE;
                    const dst = new Int8Array(36);
                    applyMove(toBoard(board), dst, WHITE, encodeMove(sq, quad, dir));
                    expect([...dst]).toEqual(rotated(expected, quad, dir));
                }
            }
        }
        expect(decodeMove(encodeMove(17, 2, 'ccw'))).toEqual({ sq: 17, quad: 2, dir: 'ccw' });
    });

    it('評価：自分の5つ並びは勝ち、相手の5つ並びは負け、両方なら 0。並びの多い方が高い', () => {
        expect(evaluate(toBoard(boardOf([0, 1, 2, 3, 4])), BLACK)).toBe(WIN);
        expect(evaluate(toBoard(boardOf([0, 1, 2, 3, 4])), WHITE)).toBe(-WIN);
        expect(evaluate(toBoard(boardOf([0, 1, 2, 3, 4], [30, 31, 32, 33, 34])), BLACK)).toBe(0);
        const three = evaluate(toBoard(boardOf([6, 7, 8], [20])), BLACK);
        const one = evaluate(toBoard(boardOf([6], [20])), BLACK);
        expect(three).toBeGreaterThan(one);
    });

    it('同じ局面なら同じ読みの結果（時間や乱数に左右されない）', () => {
        const board = boardOf([0, 8, 14], [7, 13, 20]);
        const a = analyze(board, BLACK, { depth: 3, rootLimit: 20, breadth: { 2: 6 } });
        const b = analyze(board, BLACK, { depth: 3, rootLimit: 20, breadth: { 2: 6 } });
        expect(a).toEqual(b);
    });
});

describe('手の選び方', () => {
    // 黒が 0・1・2 と右上の小盤の 5・11 を持つ：右上を反時計回りに回すと、5・11 が 3・4 に動いて5つ並ぶ
    const winBoard = () => boardOf([0, 1, 2, 5, 11], [6, 7, 13, 20, 26]);

    it('ふつう・つよいは、1手で勝てるなら、その手を選ぶ', () => {
        for (const level of ['normal', 'strong']) {
            const command = decide(viewOf(winBoard()), level);
            const game = new Game([{ name: 'a' }, { name: 'b' }], {});
            game.board = winBoard();
            game.ply = 10;
            expect(game.applyCommand(0, command), level).toBe(true);
            expect(game.winner, `${level} ${JSON.stringify(command)}`).toBe(0);
        }
    });

    it('つよいは、相手が次に勝てる手を避ける（相手の5つ並びを作る手は選ばない）', () => {
        // 白が 0・1・2 と右上の小盤の 5・11 を持つ。黒は、右上を回さないか、白に有利に動かさない手を選ぶ
        const board = boardOf([20, 26, 33], [0, 1, 2, 5, 11]);
        const view = viewOf(board, 0);
        const command = decide(view, 'strong');
        const game = new Game([{ name: 'a' }, { name: 'b' }], {});
        game.board = board;
        game.ply = 8;
        game.applyCommand(0, command);
        // 黒が負けて終わる手（白の5つ並びを作る）は選ばない
        expect(game.winner).not.toBe(1);
        // 続けて白が打っても、1手では勝てない（黒が崩している）
        if (!game.isOver()) {
            const reply = analyze(game.board, WHITE, { depth: 1 });
            expect(reply.scored.some(s => s.score >= WIN)).toBe(false);
        }
    });

    it('どの強さも、合法手だけを返す。盤が埋まる直前でも', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], {});
        for (let i = 0; i < 20 && !game.isOver(); i++) {
            for (const level of CPU_LEVELS) {
                const command = decide(createGameView(game, game.current), level);
                const probe = new Game([{ name: 'a' }, { name: 'b' }], {});
                probe.board = [...game.board];
                probe.ply = game.ply;
                probe.current = game.current;
                expect(probe.applyCommand(probe.current, command), `${level} ${JSON.stringify(command)}`).toBe(true);
            }
            const view = createGameView(game, game.current);
            game.applyCommand(game.current, decide(view, 'easy'));
        }
        // 空きが1つの局面
        const board = Array(36).fill(0).map((_, i) => (i % 3 === 0 ? BLACK : WHITE));
        board[35] = 0;
        const view = viewOf(board, board.filter(v => v === BLACK).length > board.filter(v => v === WHITE).length ? 1 : 0);
        for (const level of CPU_LEVELS) expect(chooseMove(view, level).sq).toBe(35);
    });

    it('やさしいは、無作為の手もまじる（同じ局面でも、局面が違えば別の手）', () => {
        const picks = new Set();
        for (let i = 0; i < 12; i++) {
            const board = boardOf([i % 36 === 0 ? 1 : 0, 7 + (i % 5)], []);
            picks.add(JSON.stringify(chooseMove(viewOf(board, 1), 'easy')));
        }
        expect(picks.size).toBeGreaterThan(3);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、最後まで止まらずに終わる', () => {
        const pairs = [
            ...Array.from({ length: 4 }, (_, i) => [['easy', 'easy'], i]),
            ...Array.from({ length: 4 }, (_, i) => [['normal', 'normal'], i]),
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
        expect(a.winsA).toBeGreaterThanOrEqual(10);
        const b = runMatches({ games: 8, a: 'strong', b: 'normal', opening: 2 });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThan(b.winsB);
    }, 180000);
});

describe('ふつうの見落とし', () => {
    // 手数（乱数のもと）だけを変えて、同じ盤で 100 回選ぶ
    const picks = (board) => Array.from({ length: 100 }, (_, ply) => chooseMove({ ...viewOf(board, 0), ply }, 'normal'));

    it('静かな局面では、ときどき読まずに打つので、手が散らばる', () => {
        expect(new Set(picks(boardOf([0, 14], [7, 21])).map(m => JSON.stringify(m))).size).toBeGreaterThan(25);
    });

    it('見落とすときでも、1手で勝てるなら勝つ', () => {
        const board = boardOf([0, 1, 2, 5, 11], [6, 7, 13, 20, 26]);
        picks(board).forEach(({ sq, quad, dir }) => {
            const next = [...board];
            next[sq] = BLACK;
            expect(fiveMask(rotated(next, quad, dir))).toBe(BLACK);
        });
    });
});

describe('読みの結果の固定', () => {
    it('決まった局面の手の点と並びが変わらない（計算を速くしても同じ。2人・4人の盤）', () => {
        const hash = createHash('sha1');
        const board = Array(36).fill(0);
        for (let ply = 0; ply < 20; ply++) {
            const color = 1 + (ply % 2);
            const { scored, nodes } = analyze(board, color, { depth: ply % 4 === 3 ? 3 : 1, breadth: { 3: 6, 2: 5 }, rootLimit: 12 });
            hash.update(JSON.stringify([scored, nodes, analyze(board, color).scored.slice(0, 40)]));
            board[(ply * 11 + 4) % 36] ||= color;
        }
        const wide = Array(81).fill(0);
        for (let ply = 0; ply < 40; ply++) {
            const color = 1 + (ply % 4);
            if (ply % 8 === 7) hash.update(JSON.stringify(analyzeXl(wide, color, { guard: 20 })));
            wide[(ply * 16 + 40) % 81] ||= color;
        }
        expect(hash.digest('hex')).toBe('70b65cacc67be7390e2debdaf55ac3c4e13f80a8');
    });
});
