import { describe, it, expect } from 'vitest';
import { startBoard, topology, goatMoves, tigerMoves, tigerMovesFrom, tigerCanMove, applyMove, undoMove, coordName, hashKey, positionKey, POINTS, GOAT, TIGER, TIGER_START, sideOfSeat, GOAT_SIDE, TIGER_SIDE } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

describe('盤と線', () => {
    it('25点。トラは四隅から始まる', () => {
        expect(POINTS).toHaveLength(25);
        const board = startBoard();
        expect(TIGER_START.map(i => board[i])).toEqual([2, 2, 2, 2]);
        expect(board.filter(Boolean)).toHaveLength(4);
    });

    it('斜めの線は (行+列) が偶数の点だけ。中央は8方向、辺の中点は縦横だけ', () => {
        const t = topology();
        expect(t.steps[sq([2, 2])]).toHaveLength(8);
        expect(t.steps[sq([0, 2])]).toHaveLength(5);
        expect(t.steps[sq([0, 1])].map(s => s.to).sort()).toEqual([sq([0, 0]), sq([0, 2]), sq([1, 1])].sort());
        expect(t.steps[sq([0, 0])].map(s => s.to).sort((a, b) => a - b)).toEqual([sq([0, 1]), sq([1, 0]), sq([1, 1])]);
        // 斜めの線は偶数の点どうしだけでつながる
        for (const [a, b] of t.edges) {
            const diag = Math.floor(a / 5) !== Math.floor(b / 5) && a % 5 !== b % 5;
            if (diag) expect(((Math.floor(a / 5) + (a % 5)) % 2) + ((Math.floor(b / 5) + (b % 5)) % 2)).toBe(0);
        }
        // 線の数：縦横 40、斜め 16（斜めの線が引かれる8つのマス×2本）
        expect(t.edges.length).toBe(40 + 16);
    });

    it('飛び越えは、同じ線の向こう側が盤の中にあるときだけ', () => {
        const t = topology();
        expect(t.jumps[sq([0, 0])].map(j => [j.over, j.land]).sort((a, b) => a[0] - b[0])).toEqual([[sq([0, 1]), sq([0, 2])], [sq([1, 0]), sq([2, 0])], [sq([1, 1]), sq([2, 2])]].sort((a, b) => a[0] - b[0]));
        // 辺の中点 (0,1) は斜めの線がないので、斜めには飛べない
        expect(t.jumps[sq([0, 1])].map(j => j.land).sort()).toEqual([sq([0, 3]), sq([2, 1])].sort());
    });

    it('呼び名と席・陣営', () => {
        expect([coordName(sq([4, 0])), coordName(sq([0, 4]))]).toEqual(['A1', 'E5']);
        expect([sideOfSeat(0, 0), sideOfSeat(1, 0), sideOfSeat(1, 1)]).toEqual([GOAT_SIDE, TIGER_SIDE, GOAT_SIDE]);
    });
});

describe('ヤギの手', () => {
    it('手元にいるあいだは、空き点のどこにでも置ける（動かせない）', () => {
        const board = startBoard();
        const moves = goatMoves(board, 20);
        expect(moves).toHaveLength(21);
        expect(moves.every(m => m.kind === 'place')).toBe(true);
        expect(moves.some(m => TIGER_START.includes(m.to))).toBe(false);
    });

    it('置き終えたら、隣の空き点へ動かす（後ろへも横へも）。ほかの駒の点へは行けない', () => {
        const board = boardOf([[2, 2], [2, 3]], [[1, 2]]);
        const moves = goatMoves(board, 0).filter(m => m.from === sq([2, 2]));
        expect(moves.every(m => m.kind === 'move' && m.over === -1)).toBe(true);
        expect(moves.map(m => m.to).sort((a, b) => a - b)).toEqual([sq([1, 1]), sq([1, 3]), sq([2, 1]), sq([3, 1]), sq([3, 2]), sq([3, 3])].sort((a, b) => a - b));
    });
});

describe('トラの手', () => {
    it('歩きと、飛び越え（向こうが空いているときだけ）', () => {
        const board = boardOf([[2, 3], [3, 3]], [[2, 2]]);
        const moves = tigerMovesFrom(board, sq([2, 2]));
        const jumps = moves.filter(m => m.over >= 0);
        expect(jumps.map(m => [m.over, m.to])).toEqual([[sq([2, 3]), sq([2, 4])], [sq([3, 3]), sq([4, 4])]]);
        expect(moves.filter(m => m.over < 0).map(m => m.to)).not.toContain(sq([2, 3]));
    });

    it('向こうが埋まっていたら、飛び越えられない。斜めの線のない点からは、斜めに飛べない', () => {
        const board = boardOf([[2, 3], [2, 4]], [[2, 2]]);
        expect(tigerMovesFrom(board, sq([2, 2])).some(m => m.over === sq([2, 3]))).toBe(false);
        const noDiag = boardOf([[1, 2]], [[0, 1]]);
        expect(tigerMovesFrom(noDiag, sq([0, 1])).some(m => m.over === sq([1, 2]))).toBe(false);
    });

    it('取るのは1頭まで（飛んだあとに続けては飛べない）', () => {
        const board = boardOf([[2, 1], [2, 3]], [[2, 0]]);
        expect(tigerMoves(board).every(m => m.over < 0 || m.to === sq([2, 2]))).toBe(true);
        const moves = tigerMoves(board);
        expect(moves.filter(m => m.over >= 0)).toHaveLength(1);
    });

    it('取り・戻し', () => {
        const board = boardOf([[2, 3]], [[2, 2]]);
        const jump = tigerMoves(board).find(m => m.over >= 0);
        const before = [...board];
        const piece = applyMove(board, jump, TIGER_SIDE);
        expect([board[sq([2, 2])], board[sq([2, 3])], board[sq([2, 4])]]).toEqual([0, 0, TIGER]);
        undoMove(board, jump, piece);
        expect(board).toEqual(before);
        const put = goatMoves(board, 3).find(m => m.to === sq([0, 2]));
        const p = applyMove(board, put, GOAT_SIDE);
        expect(board[sq([0, 2])]).toBe(GOAT);
        undoMove(board, put, p);
        expect(board).toEqual(before);
    });

    it('動けるかどうか。四隅で囲まれ、向こうも埋まっていれば動けない', () => {
        expect(tigerCanMove(startBoard())).toBe(true);
        // トラ (0,0) の隣 (0,1)(1,0)(1,1) と、その向こう (0,2)(2,0)(2,2) がヤギで埋まっている
        const board = boardOf([[0, 1], [1, 0], [1, 1], [0, 2], [2, 0], [2, 2]], [[0, 0]]);
        expect(tigerCanMove(board)).toBe(false);
        board[sq([2, 2])] = 0;
        expect(tigerCanMove(board)).toBe(true);
    });
});

describe('局面の鍵', () => {
    it('盤・手番・手元の数が違えば別の鍵', () => {
        const b = startBoard();
        expect(positionKey(b, 1, 20)).not.toBe(positionKey(b, 2, 20));
        expect(positionKey(b, 1, 20)).not.toBe(positionKey(b, 1, 19));
        expect(hashKey(positionKey(b, 1, 20))).toBe(hashKey(positionKey([...b], 1, 20)));
    });
});
