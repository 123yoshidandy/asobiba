import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseStones, decide, normalizeLevel, CPU_LEVELS, LEVELS, runCpuStep } from '../public/js/cpu-player.js';
import { analyze, winningCells, topCells, WIN } from '../public/js/engine.js';
import { centerOf } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { newGame, boardOf, sq, gameWith } from './helpers.js';

const viewOf = (board, current = 0, extra = {}) => createGameView(gameWith(board, { current, ...extra }), current);

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
        expect(Object.keys(LEVELS)).toEqual(CPU_LEVELS);
    });

    it('読みの打ち切りは時間でなく節の数（strong に nodeLimit がある）', () => {
        expect(LEVELS.strong.nodeLimit).toBeGreaterThan(0);
        expect(JSON.stringify(LEVELS)).not.toMatch(/ms|time/i);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、黒・白を替えて、15×15・19×19とも、最後まで止まらずに終わる', () => {
        const cases = [
            ['easy', 'easy', true, 1, 15], ['easy', 'easy', false, 2, 19], ['normal', 'normal', true, 3, 15], ['normal', 'normal', false, 4, 19],
            ['strong', 'easy', true, 5, 15], ['easy', 'strong', false, 6, 15], ['strong', 'normal', true, 7, 19]
        ];
        cases.forEach(([a, b, aFirst, seed, size]) => {
            const { game } = playMatch({ a, b, aFirst, seed, size });
            expect(game.isOver(), `${a} ${b} ${aFirst} ${seed} ${size}`).toBe(true);
        });
    }, 240000);

    it('ふつうはやさしいに、つよいはふつうに、黒・白を替えて勝ち越す（決まった乱数なので毎回同じ結果）', () => {
        const a = runMatches({ games: 8, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(6);
        const b = runMatches({ games: 12, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(8);
        expect(b.asFirst.winsA).toBeGreaterThanOrEqual(3);
        expect(b.asSecond.winsA).toBeGreaterThanOrEqual(3);
    }, 300000);
});

describe('石の選び方', () => {
    const open4 = () => boardOf([[7, 4], [7, 5], [7, 6], [7, 7]], [[2, 2], [12, 12], [3, 9]]);

    it('最初の1個は、ふつう・つよいは盤の中央。やさしいは中央のまわり。決まった局面では同じ石', () => {
        const game = newGame([false, true]);
        const view = createGameView(game, 0);
        expect(chooseStones(view, 'normal')).toEqual([centerOf(15)]);
        expect(chooseStones(view, 'strong')).toEqual([centerOf(15)]);
        const easy = chooseStones(view, 'easy');
        expect(easy).toHaveLength(1);
        expect(Math.abs((easy[0] / 15 | 0) - 7)).toBeLessThanOrEqual(2);
        expect(chooseStones(view, 'easy')).toEqual(easy);
    });

    it('どの強さも、1回で6個並べて勝てるなら勝つ', () => {
        for (const level of CPU_LEVELS) {
            const sqs = chooseStones(viewOf(open4()), level);
            expect(sqs, level).toHaveLength(2);
            const win = winningCells(open4(), 15, 1);
            expect([...sqs].sort()).toEqual([...win].sort());
        }
    });

    it('5個並びの残り1個がふさがれていなければ、それを置いて勝つ', () => {
        const board = boardOf([[7, 4], [7, 5], [7, 6], [7, 7], [7, 8]], [[7, 3], [1, 1]]);
        for (const level of CPU_LEVELS) {
            expect(chooseStones(viewOf(board), level), level).toContain(sq([7, 9]));
        }
    });

    it('ふつう・つよいは、相手の4個並びの両端をふさぐ（次の手番で相手が勝てなくなる）', () => {
        // 白の4個並び（行7の列 4〜7）。黒の番
        const board = boardOf([[2, 2], [12, 12], [3, 9]], [[7, 4], [7, 5], [7, 6], [7, 7]]);
        for (const level of ['normal', 'strong']) {
            const sqs = chooseStones(viewOf(board, 0), level);
            const after = [...board];
            sqs.forEach(s => { after[s] = 1; });
            expect(winningCells(after, 15, 2), level).toBeNull();
        }
    });

    it('つよいは、相手の5個並びの残りもふさぐ', () => {
        const board = boardOf([[1, 1]], [[7, 4], [7, 5], [7, 6], [7, 7], [7, 8]]);
        const sqs = chooseStones(viewOf(board, 0), 'strong');
        const after = [...board];
        sqs.forEach(s => { after[s] = 1; });
        expect(winningCells(after, 15, 2)).toBeNull();
    });

    it('どの強さでも、置く石は空きマスで重ならず、必要な数だけ返す。19×19でも', () => {
        for (const size of [15, 19]) {
            const game = newGame([true, true], { size });
            for (const level of CPU_LEVELS) {
                game.players.forEach(p => { p.cpuLevel = level; });
                let steps = 0;
                while (!game.isOver() && steps++ < 8) {
                    const view = createGameView(game, game.current);
                    const sqs = chooseStones(view, level);
                    expect(sqs).toHaveLength(view.need);
                    expect(new Set(sqs).size).toBe(sqs.length);
                    sqs.forEach(s => expect(game.board[s]).toBe(0));
                    expect(runCpuStep(game)).toBe(true);
                }
            }
        }
    });

    it('同じ局面なら同じ手（シード付きの決まった乱数）', () => {
        const board = boardOf([[7, 7], [7, 8]], [[6, 7], [8, 8]]);
        for (const level of CPU_LEVELS) {
            expect(chooseStones(viewOf(board), level)).toEqual(chooseStones(viewOf(board), level));
        }
    });

    it('decide は place の操作を返す', () => {
        const command = decide(viewOf(boardOf([[7, 7]], [[6, 7]])), 'normal');
        expect(command.type).toBe('place');
        expect(command.sqs).toHaveLength(2);
    });
});

describe('読み（engine）', () => {
    it('今すぐ勝てるなら、勝つ石と勝ちの点を返す', () => {
        const r = analyze(open4Board(), 15, 1, { depth: 2 });
        expect(r.scored).toHaveLength(1);
        expect(r.scored[0].score).toBe(WIN);
        expect(r.scored[0].sqs).toHaveLength(2);
    });

    it('相手に勝てる窓が1つあれば、候補の組はどれも、それをふさぐ', () => {
        const board = boardOf([[1, 1]], [[7, 4], [7, 5], [7, 6], [7, 7]]);
        const { scored } = analyze(board, 15, 1, { depth: 1 });
        expect(scored.length).toBeGreaterThan(0);
        scored.forEach(({ sqs }) => {
            const after = [...board];
            sqs.forEach(s => { after[s] = 1; });
            expect(winningCells(after, 15, 2)).toBeNull();
        });
    });

    it('ふさぎきれない（相手に勝てる窓が3つ以上離れている）ときは、負けの点', () => {
        // 白が、離れた3つの行に4個並び（どれも両端が空き）。黒は2個では全部ふさげない
        const white = [];
        [2, 7, 12].forEach(r => { for (let c = 4; c <= 7; c++) white.push([r, c]); });
        const { scored } = analyze(boardOf([[0, 0]], white), 15, 1, { depth: 1 });
        expect(scored.every(s => s.score <= -WIN / 2)).toBe(true);
    });

    it('節の数の上限で止まり、上限が小さくても手を返す', () => {
        const board = boardOf([[7, 7], [7, 8], [8, 8]], [[6, 7], [8, 9], [5, 5]]);
        const small = analyze(board, 15, 1, { depth: 3, nodeLimit: 50, exact: false, root: [6, 4], inner: [4, 3] });
        expect(small.scored.length).toBeGreaterThan(0);
        expect(small.nodes).toBeLessThanOrEqual(60);
        const same = analyze(board, 15, 1, { depth: 3, nodeLimit: 50, exact: false, root: [6, 4], inner: [4, 3] });
        expect(same).toEqual(small);
    });

    it('石の近くの空きマスだけを候補にする', () => {
        const board = boardOf([[7, 7]]);
        const cells = topCells(board, 15, 2, 100);
        expect(cells.length).toBeGreaterThan(0);
        cells.forEach(s => {
            const r = (s / 15) | 0;
            const c = s % 15;
            expect(Math.max(Math.abs(r - 7), Math.abs(c - 7))).toBeLessThanOrEqual(2);
            expect(board[s]).toBe(0);
        });
    });

    function open4Board() {
        return boardOf([[7, 4], [7, 5], [7, 6], [7, 7]], [[2, 2], [12, 12], [3, 9]]);
    }
});

describe('ふつうの見落とし', () => {
    // 手数（乱数のもと）だけを変えて、同じ盤で繰り返し選ぶ
    const picks = (board, count) => Array.from({ length: count }, (_, ply) => chooseStones({ ...viewOf(board, 0), ply }, 'normal'));
    const put = (board, sqs) => { const next = [...board]; sqs.forEach(s => { next[s] = 1; }); return next; };

    it('静かな局面では、ときどき読まずに置くので、手が散らばる', () => {
        const board = boardOf([[7, 7], [7, 8]], [[6, 7], [8, 8]]);
        expect(new Set(picks(board, 100).map(String)).size).toBeGreaterThan(20);
    });

    it('見落とすときでも、勝てるなら勝つ', () => {
        const board = boardOf([[7, 4], [7, 5], [7, 6], [7, 7]], [[2, 2], [12, 12], [3, 9]]);
        const win = winningCells(board, 15, 1);
        picks(board, 100).forEach(sqs => expect([...sqs].sort()).toEqual([...win].sort()));
    });

    it('相手の4個は、たいていふさぐが、ときどき見落とす', () => {
        const board = boardOf([[2, 2], [12, 12], [3, 9]], [[7, 4], [7, 5], [7, 6], [7, 7]]);
        const blocked = picks(board, 200).filter(sqs => !winningCells(put(board, sqs), 15, 2)).length;
        expect(blocked).toBeGreaterThan(170);
        expect(blocked).toBeLessThan(200);
    });
});
