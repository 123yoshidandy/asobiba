import { describe, it, expect } from 'vitest';
import { startBoard, legalMoves, capturesFrom, stepsFrom, findMove, boardAfter, boardAtStep, countPieces, STEP_TO, JUMP_TABLE, hasDiagonals, coordName, positionKey, FIRST, SECOND } from '../public/js/rules.js';
import { boardOf, sq, pathOf } from './helpers.js';

describe('盤と始めの並び', () => {
    it('5×5 の交点で、各12個。真ん中だけが空き。黒は下、白は上', () => {
        const board = startBoard();
        expect(board).toHaveLength(25);
        expect(countPieces(board)).toEqual({ 1: 12, 2: 12 });
        expect(board[sq([2, 2])]).toBe(0);
        expect(board[sq([4, 0])]).toBe(FIRST);
        expect(board[sq([0, 4])]).toBe(SECOND);
        // 真ん中の段：左の2つが白、右の2つが黒
        expect([0, 1, 3, 4].map(c => board[sq([2, c])])).toEqual([2, 2, 1, 1]);
    });

    it('斜めの線は (行+列) が偶数の点だけ。線のつながり方は対称', () => {
        expect(hasDiagonals(sq([2, 2]))).toBe(true);
        expect(hasDiagonals(sq([1, 2]))).toBe(false);
        expect(STEP_TO[sq([2, 2])]).toHaveLength(8);
        expect(STEP_TO[sq([1, 2])]).toHaveLength(4);
        expect(STEP_TO[sq([0, 0])]).toHaveLength(3);
        expect(STEP_TO[sq([0, 1])]).toHaveLength(3);
        for (let a = 0; a < 25; a++) STEP_TO[a].forEach(b => expect(STEP_TO[b]).toContain(a));
        // 飛び越えの先は、2つ先の点（線の上）
        JUMP_TABLE.forEach((list, a) => list.forEach(([mid, land]) => {
            expect(STEP_TO[a]).toContain(mid);
            expect(STEP_TO[mid]).toContain(land);
        }));
    });

    it('始めの黒の手は、真ん中の隣へ動く4つ（取りはない）。白も対称に4つ', () => {
        const board = startBoard();
        const black = legalMoves(board, FIRST);
        expect(black.every(m => m.capture === 0 && m.to === sq([2, 2]))).toBe(true);
        expect(black.map(m => m.from).sort((a, b) => a - b)).toEqual([sq([2, 3]), sq([3, 1]), sq([3, 2]), sq([3, 3])]);
        expect(legalMoves(board, SECOND).map(m => m.from).sort((a, b) => a - b)).toEqual([sq([1, 1]), sq([1, 2]), sq([1, 3]), sq([2, 1])]);
    });

    it('呼び名（A〜E・下から1〜5）', () => {
        expect(coordName(sq([4, 0]))).toBe('A1');
        expect(coordName(sq([0, 4]))).toBe('E5');
    });
});

describe('動き（取らない）', () => {
    it('斜めの線のない点からは、縦横の4方向だけ。ある点からは8方向', () => {
        expect(stepsFrom(boardOf([[1, 2]]), sq([1, 2]))).toHaveLength(4);
        expect(stepsFrom(boardOf([[2, 2]]), sq([2, 2]))).toHaveLength(8);
        expect(stepsFrom(boardOf([[2, 2]], [[2, 3]]), sq([2, 2]))).toHaveLength(7);
    });

    it('後ろにも動ける（前だけという決まりはない）', () => {
        const moves = legalMoves(boardOf([[3, 2]]), FIRST);
        expect(moves.map(m => m.to)).toContain(sq([4, 2]));
        expect(moves.map(m => m.to)).toContain(sq([2, 2]));
    });
});

describe('取り', () => {
    it('縦・横・斜めに、隣の相手の駒を飛び越えて、すぐ向こうの空きへ。飛び越えた駒を取る', () => {
        const ortho = capturesFrom(boardOf([[3, 2]], [[2, 2]]), sq([3, 2]));
        expect(ortho.map(m => m.path)).toEqual([pathOf([3, 2], [1, 2])]);
        expect(ortho[0].over).toEqual([sq([2, 2])]);
        const diag = capturesFrom(boardOf([[3, 1]], [[2, 2]]), sq([3, 1]));
        expect(diag.map(m => m.to)).toEqual([sq([1, 3])]);
    });

    it('向こうが埋まっている・自分の駒・遠い駒は飛べない', () => {
        expect(capturesFrom(boardOf([[3, 2]], [[2, 2], [1, 2]]), sq([3, 2]))).toEqual([]);
        expect(capturesFrom(boardOf([[3, 2], [2, 2]]), sq([3, 2]))).toEqual([]);
        expect(capturesFrom(boardOf([[4, 2]], [[2, 2]]), sq([4, 2]))).toEqual([]);
    });

    it('斜めの線のない点どうしの斜めには、飛べない', () => {
        // (2,1) と (1,2) は斜めに隣り合うが、どちらも斜めの線のない点
        expect(capturesFrom(boardOf([[2, 1]], [[1, 2]]), sq([2, 1]))).toEqual([]);
    });

    it('盤の外へは飛べない', () => {
        expect(capturesFrom(boardOf([[1, 2]], [[0, 2]]), sq([1, 2]))).toEqual([]);
    });

    it('飛んだあと、さらに飛べるなら続けて飛ぶ（向きは変えてよい）。途中では止まれない', () => {
        const board = boardOf([[4, 0]], [[3, 1], [2, 3]]);
        const moves = capturesFrom(board, sq([4, 0]));
        expect(moves).toHaveLength(1);
        expect(moves[0].path).toEqual(pathOf([4, 0], [2, 2], [2, 4]));
        expect(moves[0].over).toEqual([sq([3, 1]), sq([2, 3])]);
        expect(moves[0].capture).toBe(2);
        expect(findMove(board, FIRST, pathOf([4, 0], [2, 2]))).toBeNull();
        expect(findMove(board, FIRST, pathOf([4, 0], [2, 2], [2, 4]))).not.toBeNull();
    });

    it('分かれ道は、どちらの手も指せる', () => {
        // (2,2) に着いたあと、右へ (2,3) を飛ぶか、上へ (1,2) を飛ぶか
        const board = boardOf([[4, 0]], [[3, 1], [2, 3], [1, 2]]);
        const paths = capturesFrom(board, sq([4, 0])).map(m => m.path.join('-')).sort();
        expect(paths).toEqual([pathOf([4, 0], [2, 2], [0, 2]), pathOf([4, 0], [2, 2], [2, 4])].map(p => p.join('-')).sort());
    });

    it('同じ駒を2度は飛べない（飛び越えた駒はその場で取る）。始めの点に戻る周回もできる', () => {
        const board = boardOf([[0, 0]], [[0, 1], [1, 2], [2, 1], [1, 0]]);
        const moves = capturesFrom(board, sq([0, 0]));
        const loop = moves.find(m => m.capture === 4);
        expect(loop).toBeTruthy();
        expect(loop.to).toBe(loop.from);
        const { board: after, taken } = boardAfter(board, loop);
        expect(taken).toHaveLength(4);
        expect(countPieces(after)).toEqual({ 1: 1, 2: 0 });
        expect(after[sq([0, 0])]).toBe(FIRST);
    });

    it('取る義務：取れる手があるときは、取る手だけが指せる手になる', () => {
        const board = boardOf([[3, 2], [4, 4]], [[2, 2], [0, 0]]);
        const moves = legalMoves(board, FIRST);
        expect(moves.length).toBeGreaterThan(0);
        expect(moves.every(m => m.capture > 0)).toBe(true);
        expect(moves.every(m => m.from === sq([3, 2]))).toBe(true);
        // 取れなければ、取らない動き
        expect(legalMoves(boardOf([[4, 4]], [[0, 0]]), FIRST).every(m => m.capture === 0)).toBe(true);
    });

    it('取る数は自由（多く取る必要はない）：2つの取りがあれば、どちらも指せる', () => {
        const board = boardOf([[3, 2], [4, 4]], [[2, 2], [3, 4], [0, 0]]);
        const moves = legalMoves(board, FIRST);
        expect(new Set(moves.map(m => m.from))).toEqual(new Set([sq([3, 2]), sq([4, 4])]));
    });
});

describe('盤の更新', () => {
    it('boardAfter：動いて、飛び越えた駒が消える。元の盤は変わらない', () => {
        const board = boardOf([[3, 2]], [[2, 2]]);
        const move = legalMoves(board, FIRST)[0];
        const { board: after, taken } = boardAfter(board, move);
        expect(after[sq([3, 2])]).toBe(0);
        expect(after[sq([1, 2])]).toBe(1);
        expect(after[sq([2, 2])]).toBe(0);
        expect(taken).toEqual([sq([2, 2])]);
        expect(board[sq([3, 2])]).toBe(1);
    });

    it('boardAtStep：連続ジャンプの途中まで動かした盤', () => {
        const board = boardOf([[4, 0]], [[3, 1], [2, 3]]);
        const path = pathOf([4, 0], [2, 2], [2, 4]);
        const mid = boardAtStep(board, path, 2);
        expect(mid[sq([2, 2])]).toBe(1);
        expect(mid[sq([4, 0])]).toBe(0);
        expect(mid[sq([3, 1])]).toBe(0);
        expect(mid[sq([2, 3])]).toBe(2);
        expect(boardAtStep(board, path, 1)).toEqual(board);
        expect(boardAtStep(board, path, 3)).toEqual(boardAfter(board, capturesFrom(board, sq([4, 0]))[0]).board);
    });

    it('局面の見分けは、並びと手番で決まる', () => {
        const board = startBoard();
        expect(positionKey(board, 1)).not.toBe(positionKey(board, 2));
        expect(positionKey(board, 1)).toBe(positionKey([...board], 1));
    });
});
