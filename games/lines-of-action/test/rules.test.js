import { describe, it, expect } from 'vitest';
import { N, CELLS, FIRST, SECOND, startBoard, destinationsFrom, legalMoves, lineCount, boardAfter, groupsOf, isConnected, countPieces, coordName, positionHash, sideOfSeat, otherSide } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

const dests = (board, rc) => destinationsFrom(board, sq(rc)).sort((a, b) => a - b);
const cells = (list) => list.map(sq).sort((a, b) => a - b);

describe('始めの並び', () => {
    it('8×8で、黒は上と下の辺、白は左と右の辺に6個ずつ（角は空き）', () => {
        const b = startBoard();
        expect(N).toBe(8);
        expect(b).toHaveLength(CELLS);
        expect(countPieces(b)).toEqual({ 1: 12, 2: 12 });
        for (let i = 1; i <= 6; i++) {
            expect([b[sq([0, i])], b[sq([7, i])]]).toEqual([FIRST, FIRST]);
            expect([b[sq([i, 0])], b[sq([i, 7])]]).toEqual([SECOND, SECOND]);
        }
        [[0, 0], [0, 7], [7, 0], [7, 7]].forEach(rc => expect(b[sq(rc)]).toBe(0));
    });

    it('どちらの陣営も、始めに動ける手は36', () => {
        const b = startBoard();
        expect(legalMoves(b, FIRST)).toHaveLength(36);
        expect(legalMoves(b, SECOND)).toHaveLength(36);
    });

    it('陣営と席の対応', () => {
        expect(sideOfSeat(0, 0)).toBe(FIRST);
        expect(sideOfSeat(1, 0)).toBe(SECOND);
        expect(sideOfSeat(1, 1)).toBe(FIRST);
        expect(otherSide(FIRST)).toBe(SECOND);
        expect(coordName(sq([7, 0]))).toBe('a1');
        expect(coordName(sq([0, 7]))).toBe('h8');
    });
});

describe('駒の動き（進む距離は、その線の上の駒の数）', () => {
    it('線の上の駒の総数は、自分・相手・動かす駒自身を含めて数える', () => {
        const b = boardOf([[3, 3], [3, 1]], [[3, 6], [5, 5]]);
        expect(lineCount(b, sq([3, 3]), 1)).toBe(3);    // 横：(3,1)(3,3)(3,6)
        expect(lineCount(b, sq([3, 3]), 0)).toBe(1);    // 縦
        expect(lineCount(b, sq([3, 3]), 2)).toBe(2);    // 左上〜右下：(3,3)(5,5)
        expect(lineCount(b, sq([3, 3]), 3)).toBe(1);    // 右上〜左下
    });

    it('1個だけの駒は、8方向に1マスずつ動ける', () => {
        const b = boardOf([[4, 4]]);
        expect(dests(b, [4, 4])).toEqual(cells([[3, 3], [3, 4], [3, 5], [4, 3], [4, 5], [5, 3], [5, 4], [5, 5]]));
    });

    it('横の線に3個あれば、横へちょうど3マス進める（左右）', () => {
        const b = boardOf([[4, 3], [4, 4], [4, 6]]);
        const d = dests(b, [4, 4]);
        expect(d).toContain(sq([4, 7]));     // 右へ3：自分の駒（4,6）を飛び越す
        expect(d).toContain(sq([4, 1]));     // 左へ3
        expect(d).not.toContain(sq([4, 5]));
        expect(d).not.toContain(sq([4, 6])); // 自分の駒の上には止まれない
    });

    it('自分の駒は飛び越せる', () => {
        const b = boardOf([[4, 0], [4, 1]]);
        expect(dests(b, [4, 0])).toContain(sq([4, 2]));
    });

    it('相手の駒は飛び越せない', () => {
        const b = boardOf([[4, 0]], [[4, 1]]);
        expect(dests(b, [4, 0])).not.toContain(sq([4, 2]));
    });

    it('止まるマスに相手の駒があれば、動ける（取る）', () => {
        const b = boardOf([[4, 0], [4, 2]], [[4, 3]]);
        // 横に3個：(4,0)から右へ3 → (4,3) の相手の駒の上に止まる（途中は自分の駒だけ）
        expect(dests(b, [4, 0])).toContain(sq([4, 3]));
        const m = legalMoves(b, FIRST).find(x => x.from === sq([4, 0]) && x.to === sq([4, 3]));
        expect(m.capture).toBe(1);
        const { board, taken } = boardAfter(b, sq([4, 0]), sq([4, 3]));
        expect(taken).toEqual([sq([4, 3])]);
        expect(board[sq([4, 3])]).toBe(FIRST);
        expect(board[sq([4, 0])]).toBe(0);
        expect(countPieces(board)).toEqual({ 1: 2, 2: 0 });
    });

    it('止まるマスに自分の駒があってはいけない', () => {
        const b = boardOf([[4, 0], [4, 2]]);
        expect(dests(b, [4, 0])).not.toContain(sq([4, 2]));
    });

    it('盤の外へは出られない（角の駒は3方向だけ）', () => {
        const b = boardOf([[0, 0]]);
        expect(dests(b, [0, 0])).toEqual(cells([[0, 1], [1, 0], [1, 1]]));
    });

    it('斜めの線の数え方：両方向の駒を数える', () => {
        // 右上〜左下の線：(5,1)(4,2)(3,3)(2,4) の4個。(5,1) から右上へ4 は (1,5)
        const b = boardOf([[5, 1], [4, 2], [3, 3], [2, 4]]);
        expect(lineCount(b, sq([5, 1]), 3)).toBe(4);
        expect(dests(b, [5, 1])).toContain(sq([1, 5]));
    });

    it('進む先が盤の外になる方向へは動けない', () => {
        const b = boardOf([[0, 0], [1, 1], [2, 2]]);
        // (0,0) から右下へ3 は (3,3)
        expect(dests(b, [0, 0])).toContain(sq([3, 3]));
        // (2,2) から左上へ3 は盤の外。右下へは動ける
        expect(dests(b, [2, 2])).toContain(sq([5, 5]));
        expect(dests(b, [2, 2])).not.toContain(sq([0, 0]));
    });
});

describe('連結の判定', () => {
    it('縦・横・斜めに隣り合えばつながる', () => {
        const b = boardOf([[2, 2], [3, 3], [3, 4], [4, 4]], [[0, 0]]);
        expect(isConnected(b, FIRST)).toBe(true);
        expect(groupsOf(b, FIRST)).toHaveLength(1);
    });

    it('離れた駒があればつながっていない。塊は大きい順に返す', () => {
        const b = boardOf([[2, 2], [2, 3], [6, 6]]);
        expect(isConnected(b, FIRST)).toBe(false);
        const g = groupsOf(b, FIRST);
        expect(g.map(x => x.length)).toEqual([2, 1]);
    });

    it('駒が1つだけなら連結。駒がなければ連結ではない', () => {
        expect(isConnected(boardOf([[3, 3]]), FIRST)).toBe(true);
        expect(isConnected(boardOf([[3, 3]]), SECOND)).toBe(false);
    });

    it('始めの並びはつながっていない', () => {
        const b = startBoard();
        expect(isConnected(b, FIRST)).toBe(false);
        expect(isConnected(b, SECOND)).toBe(false);
        expect(groupsOf(b, FIRST)).toHaveLength(2);
    });
});

describe('局面の印', () => {
    it('盤と手番で決まる。手番が違えば違う印', () => {
        const b = startBoard();
        expect(positionHash(b, FIRST)).toBe(positionHash([...b], FIRST));
        expect(positionHash(b, FIRST)).not.toBe(positionHash(b, SECOND));
        const { board } = boardAfter(b, sq([0, 3]), sq([2, 3]));
        expect(positionHash(board, FIRST)).not.toBe(positionHash(b, FIRST));
    });
});

describe('負けになる取りの印', () => {
    it('lose に指定したマスにだけ×が付く', async () => {
        const { boardSvg } = await import('../public/js/board-svg.js');
        expect(boardSvg({ lose: new Set([9]) }).match(/class="lose-x"/g)).toHaveLength(1);
        expect(boardSvg({})).not.toContain('lose-x');
    });
});
