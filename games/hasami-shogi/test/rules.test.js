import { describe, it, expect } from 'vitest';
import { startBoard, destinationsFrom, capturesOf, legalMoves, movesFrom, countPieces, boardAfter, coordName, positionHash, normalizeRule, sideOfSeat, CORNERS, FIRST, SECOND } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

describe('始めの並び', () => {
    it('9×9で、先手が一番下の段、後手が一番上の段に9枚ずつ', () => {
        const board = startBoard();
        expect(board).toHaveLength(81);
        expect(countPieces(board)).toEqual({ 1: 9, 2: 9 });
        for (let c = 0; c < 9; c++) {
            expect(board[sq([8, c])]).toBe(FIRST);
            expect(board[sq([0, c])]).toBe(SECOND);
        }
        expect(board.slice(9, 72).every(v => v === 0)).toBe(true);
    });

    it('始めの手は、前へ1〜7マス進める 9×7=63通り（横へは動けない）', () => {
        expect(legalMoves(startBoard(), FIRST)).toHaveLength(63);
        expect(legalMoves(startBoard(), SECOND)).toHaveLength(63);
    });

    it('呼び名は将棋と同じ（右から筋、上から段）', () => {
        expect(coordName(sq([0, 8]))).toBe('1一');
        expect(coordName(sq([8, 0]))).toBe('9九');
        expect(coordName(sq([4, 4]))).toBe('5五');
    });

    it('勝ち方の名前を読み替える（知らない値は五枚取り）。席と陣営の対応', () => {
        expect(['five', 'all', 'x', undefined].map(normalizeRule)).toEqual(['five', 'all', 'five', 'five']);
        expect(sideOfSeat(0)).toBe(FIRST);
        expect(sideOfSeat(1)).toBe(SECOND);
        expect(sideOfSeat(1, 1)).toBe(FIRST);
    });
});

describe('駒の動き', () => {
    it('縦横にいくらでも進む。駒は飛び越えられず、斜めには動けない', () => {
        const board = boardOf([[4, 4], [4, 7]], [[1, 4]]);
        const to = destinationsFrom(board, sq([4, 4])).sort((a, b) => a - b);
        const expected = [
            sq([2, 4]), sq([3, 4]), sq([5, 4]), sq([6, 4]), sq([7, 4]), sq([8, 4]),   // 上は (1,4) の手前まで
            sq([4, 0]), sq([4, 1]), sq([4, 2]), sq([4, 3]), sq([4, 5]), sq([4, 6])    // 右は (4,7) の手前まで
        ].sort((a, b) => a - b);
        expect(to).toEqual(expected);
    });

    it('駒のないマスからは動けず、相手の駒は動かせない', () => {
        const board = boardOf([[4, 4]], [[0, 0]]);
        expect(destinationsFrom(board, sq([5, 5]))).toEqual([]);
        expect(movesFrom(board, FIRST, sq([0, 0]))).toEqual([]);
        expect(movesFrom(board, FIRST, sq([4, 4])).length).toBe(16);
    });
});

describe('取り', () => {
    it('縦か横に、2つの駒で挟むと取れる', () => {
        const board = boardOf([[4, 0], [7, 2]], [[4, 1]]);
        expect(capturesOf(board, sq([7, 2]), sq([4, 2]))).toEqual([sq([4, 1])]);
        // 縦
        const v = boardOf([[0, 3], [5, 3]], [[1, 3]]);
        expect(capturesOf(v, sq([5, 3]), sq([2, 3]))).toEqual([sq([1, 3])]);
    });

    it('続けて並んだ相手の駒は、まとめて何枚でも取れる', () => {
        const board = boardOf([[3, 4], [6, 0]], [[3, 1], [3, 2], [3, 3]]);
        expect(capturesOf(board, sq([6, 0]), sq([3, 0])).sort()).toEqual([sq([3, 1]), sq([3, 2]), sq([3, 3])].sort());
        // 向こう側に自分の駒がなければ、取れない
        const open = boardOf([[3, 5], [6, 0]], [[3, 1], [3, 2], [3, 3]]);
        expect(capturesOf(open, sq([6, 0]), sq([3, 0]))).toEqual([]);
    });

    it('間に自分の駒や空きがあれば取れない。挟む相手の駒は連続していなければならない', () => {
        const gap = boardOf([[3, 4], [6, 0]], [[3, 1], [3, 3]]);
        expect(capturesOf(gap, sq([6, 0]), sq([3, 0]))).toEqual([]);
        const own = boardOf([[3, 3], [3, 4], [6, 0]], [[3, 1], [3, 2]]);
        expect(capturesOf(own, sq([6, 0]), sq([3, 0])).sort()).toEqual([sq([3, 1]), sq([3, 2])].sort());
    });

    it('縦と横で同時に挟めば、両方取れる', () => {
        // (4,4) へ動かすと、右の (4,5) は (4,6) と、下の (5,4) は (6,4) と挟む
        const board = boardOf([[4, 6], [6, 4], [0, 4]], [[4, 5], [5, 4]]);
        expect(capturesOf(board, sq([0, 4]), sq([4, 4])).sort()).toEqual([sq([4, 5]), sq([5, 4])].sort());
    });

    it('自分から挟まれる場所へ入っても取られない（取るのは動かした側だけ）', () => {
        const board = boardOf([[5, 2]], [[3, 1], [3, 3]]);
        expect(capturesOf(board, sq([5, 2]), sq([3, 2]))).toEqual([]);
        const { board: after } = boardAfter(board, sq([5, 2]), sq([3, 2]));
        expect(after[sq([3, 2])]).toBe(FIRST);
        expect(countPieces(after)).toEqual({ 1: 1, 2: 2 });
    });

    it('動かす前のマスは空きとして数える（動かした駒が挟みの相手になることはない）', () => {
        // 同じ段の左へ1マス動かす。元のマス (3,2) は空きになるので、(3,1) の相手は挟まれない
        const board = boardOf([[3, 2]], [[3, 0]]);
        expect(capturesOf(board, sq([3, 2]), sq([3, 1]))).toEqual([]);
    });

    it('辺に沿った一直線でも挟める。盤の外は挟みに使えない', () => {
        const edge = boardOf([[0, 0], [6, 3]], [[0, 1], [0, 2]]);
        expect(capturesOf(edge, sq([6, 3]), sq([0, 3])).sort()).toEqual([sq([0, 1]), sq([0, 2])].sort());
        // 端の駒は、盤の外側からは挟めない
        const wall = boardOf([[5, 1]], [[0, 2]]);
        expect(capturesOf(wall, sq([5, 1]), sq([1, 1]))).toEqual([]);
    });
});

describe('角の駒', () => {
    it('四隅の駒は、隣の2マスが両方とも相手の駒になると取れる（最後の1マスへ動かした手で）', () => {
        const board = boardOf([[0, 1], [3, 0]], [[0, 0]]);
        expect(capturesOf(board, sq([3, 0]), sq([1, 0]))).toEqual([sq([0, 0])]);
        const board2 = boardOf([[1, 0], [3, 1]], [[0, 0]]);
        expect(capturesOf(board2, sq([3, 1]), sq([0, 1]))).toEqual([sq([0, 0])]);
    });

    it('片方だけでは取れない。ほかの角でも同じ', () => {
        const half = boardOf([[3, 0]], [[0, 0]]);
        expect(capturesOf(half, sq([3, 0]), sq([1, 0]))).toEqual([]);
        CORNERS.forEach(corner => {
            const r = Math.floor(corner / 9);
            const c = corner % 9;
            const inR = r === 0 ? 1 : 7;
            const inC = c === 0 ? 1 : 7;
            const far = r === 0 ? 5 : 3;
            const board = Array(81).fill(0);
            board[corner] = SECOND;
            board[sq([r, inC])] = FIRST;
            board[sq([far, c])] = FIRST;
            expect(capturesOf(board, sq([far, c]), sq([inR, c])), `corner ${corner}`).toEqual([corner]);
        });
    });
});

describe('一覧と局面の印', () => {
    it('legalMoves は取れる数を持つ。boardAfter は取った駒を除く', () => {
        const board = boardOf([[4, 0], [7, 2]], [[4, 1]]);
        const move = legalMoves(board, FIRST).find(m => m.from === sq([7, 2]) && m.to === sq([4, 2]));
        expect(move.capture).toBe(1);
        const { board: after, taken } = boardAfter(board, sq([7, 2]), sq([4, 2]));
        expect(taken).toEqual([sq([4, 1])]);
        expect(after[sq([4, 1])]).toBe(0);
        expect(board[sq([4, 1])]).toBe(SECOND);
    });

    it('局面の印は、盤か手番が違えば変わる', () => {
        const a = startBoard();
        expect(positionHash(a, FIRST)).toBe(positionHash([...a], FIRST));
        expect(positionHash(a, FIRST)).not.toBe(positionHash(a, SECOND));
        const b = [...a];
        b[sq([8, 0])] = 0;
        b[sq([7, 0])] = FIRST;
        expect(positionHash(b, FIRST)).not.toBe(positionHash(a, FIRST));
    });
});
