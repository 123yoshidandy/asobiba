import { describe, it, expect } from 'vitest';
import { classify, pickTurningPoints, createAnalysis, framesOf } from '../public/js/turning-points.js';
import { judge, THRESHOLD } from '../public/js/turning-judge.js';
import { applyMove, legalMoves } from '../public/js/rules.js';

const run = (steps, judgeOne, threshold) => {
    const analysis = createAnalysis({ steps, judge: judgeOne, threshold });
    while (analysis.step());
    return analysis.marks;
};

describe('分かれ目の選び方', () => {
    it('勝ちを逃した手・負けになった手を先に、ほかは下がりの大きい順で、最大3手を手順の順に返す', () => {
        const move = (index, bestScore, score, seat = index % 2) => ({ index, seat, bestScore, score });
        const marks = pickTurningPoints([move(0, 50, 45), move(1, 300, 0), move(2, 100001, 10), move(3, 0, -100001), move(4, 500, 0), move(5, 400, 0)], 100);
        expect(marks.map(m => m.index)).toEqual([2, 3, 4]);
        expect(marks.map(m => m.kind)).toEqual(['missedWin', 'losing', 'drop']);
    });

    it('差が小さい手と、どちらでも勝ち・負けの手には印を付けない', () => {
        expect(classify({ bestScore: 50, score: 40 }, 100)).toBeNull();
        expect(classify({ bestScore: 100005, score: 100001 }, 100)).toBeNull();
        expect(classify({ bestScore: -100001, score: -100005 }, 100)).toBeNull();
    });

    it('続けて勝ちを逃したときは、最初の手だけ', () => {
        const miss = (index) => ({ index, seat: 0, bestScore: 100001, score: 0 });
        expect(pickTurningPoints([miss(0), miss(2), miss(4)], 100).map(m => m.index)).toEqual([0]);
    });

    it('途中が抜けている局面は調べない', () => {
        expect(run([{ ply: 0 }, { ply: 2 }], () => { throw new Error('呼ばれない'); }, 1)).toEqual([]);
    });

    it('見返しから全部の局面を取り出して、見ている位置は元に戻す', () => {
        let at = 2;
        const review = {
            status: () => ({ ply: at }),
            step: (delta) => { at = Math.max(0, Math.min(3, at + delta)); },
            apply: () => ({ ply: at })
        };
        expect(framesOf(review, { ply: 3 }, null).map(f => f.ply)).toEqual([0, 1, 2, 3]);
        expect(at).toBe(2);
    });
});

describe('勝ちを逃した手', () => {
    it('印が付き、一番の手が分かる。結果は毎回同じ', () => {
        const sq = (r, c) => r * 8 + c;
        const board = Array(64).fill(0);
        board[sq(5, 2)] = 1;
        board[sq(5, 4)] = 1;
        board[sq(4, 3)] = 2;
        board[sq(2, 5)] = 2;
        const moves = legalMoves(board, 1);
        const single = moves.find(m => m.caps.length === 1);
        const position = { board, current: 0, redSeat: 0, ply: 0 };
        const next = { board: applyMove(board, single), ply: 1 };
        const expected = moves.find(m => m.caps.length === 2);
        const marks = run([position, next], judge, THRESHOLD);
        expect(marks).toHaveLength(1);
        expect(marks[0]).toMatchObject({ index: 0, kind: 'missedWin' });
        expect(marks[0].best).toEqual(expected);
        expect(run([position, next], judge, THRESHOLD)).toEqual(marks);
    });
});
