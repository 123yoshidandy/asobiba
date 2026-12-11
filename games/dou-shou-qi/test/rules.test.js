import { describe, it, expect } from 'vitest';
import {
    COLS, ROWS, CELLS, FIRST, SECOND, DEN, RAT, CAT, DOG, WOLF, LEOPARD, TIGER, LION, ELEPHANT,
    startBoard, legalMoves, canCapture, generateMoves, isWater, trapOwner, denOwner, pieceSide, pieceType, makePiece, sideOfSeat,
    coordName, countPieces, strengthOf, boardAfter, positionHash, cellOf
} from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

const targets = (board, side, from) => legalMoves(board, side).filter(m => m.from === from).map(m => m.to).sort((a, b) => a - b);
const sorted = (cells) => cells.map(sq).sort((a, b) => a - b);

describe('盤と始めの並び', () => {
    it('7列×9行。川は2つの 2×3、巣は両端の中央、罠は巣の前と左右', () => {
        expect([COLS, ROWS, CELLS]).toEqual([7, 9, 63]);
        let water = 0;
        for (let i = 0; i < CELLS; i++) if (isWater(i)) water++;
        expect(water).toBe(12);
        [[3, 1], [3, 2], [5, 1], [5, 2], [3, 4], [3, 5], [4, 4], [5, 5]].forEach(rc => expect(isWater(sq(rc))).toBe(true));
        [[3, 0], [3, 3], [3, 6], [2, 1]].forEach(rc => expect(isWater(sq(rc))).toBe(false));
        expect(denOwner(DEN[1])).toBe(1);
        expect(denOwner(DEN[2])).toBe(2);
        expect([sq([8, 3]), sq([0, 3])]).toEqual([DEN[1], DEN[2]]);
        expect([[8, 2], [8, 4], [7, 3]].map(rc => trapOwner(sq(rc)))).toEqual([1, 1, 1]);
        expect([[0, 2], [0, 4], [1, 3]].map(rc => trapOwner(sq(rc)))).toEqual([2, 2, 2]);
    });

    it('8匹ずつ。後手が上、先手は上下左右を反対にした位置', () => {
        const b = startBoard();
        expect(countPieces(b)).toEqual({ 1: 8, 2: 8 });
        expect(b[sq([0, 0])]).toBe(makePiece(SECOND, LION));
        expect(b[sq([0, 6])]).toBe(makePiece(SECOND, TIGER));
        expect(b[sq([2, 6])]).toBe(makePiece(SECOND, ELEPHANT));
        expect(b[sq([2, 0])]).toBe(makePiece(SECOND, RAT));
        expect(b[sq([8, 6])]).toBe(makePiece(FIRST, LION));
        expect(b[sq([8, 0])]).toBe(makePiece(FIRST, TIGER));
        expect(b[sq([6, 0])]).toBe(makePiece(FIRST, ELEPHANT));
        expect(b[sq([6, 6])]).toBe(makePiece(FIRST, RAT));
        // 巣・罠・川は空き
        for (let i = 0; i < CELLS; i++) if (isWater(i) || denOwner(i)) expect(b[i]).toBe(0);
        expect(strengthOf(b)).toEqual({ 1: 36, 2: 36 });
    });

    it('駒の種類・陣営の対応と、席と陣営の対応', () => {
        expect([makePiece(FIRST, LION), makePiece(SECOND, LION)]).toEqual([7, 15]);
        expect([pieceSide(7), pieceSide(15), pieceSide(0)]).toEqual([1, 2, 0]);
        expect([pieceType(7), pieceType(15)]).toEqual([7, 7]);
        expect([sideOfSeat(0), sideOfSeat(1), sideOfSeat(0, 1), sideOfSeat(1, 1)]).toEqual([1, 2, 2, 1]);
        expect(coordName(sq([8, 6]))).toBe('11');
        expect(coordName(sq([0, 0]))).toBe('79');
    });

    it('始めの手は、先手・後手とも同じ数（左右上下の対称）', () => {
        expect(legalMoves(startBoard(), FIRST).length).toBe(legalMoves(startBoard(), SECOND).length);
    });
});

describe('駒の動き', () => {
    it('縦横に1マス。ななめと2マス進みはできない', () => {
        const b = boardOf([[7, 1, 1, DOG]]);
        expect(targets(b, 1, sq([7, 1]))).toEqual(sorted([[6, 1], [7, 0], [7, 2], [8, 1]]));
    });

    it('川に入れるのはネズミだけ。ほかの駒は川の手前で止まる', () => {
        const rat = boardOf([[2, 1, 1, RAT]]);
        expect(targets(rat, 1, sq([2, 1]))).toContain(sq([3, 1]));
        for (const type of [CAT, DOG, WOLF, LEOPARD, ELEPHANT]) {
            const b = boardOf([[2, 1, 1, type]]);
            expect(targets(b, 1, sq([2, 1])), `${type}`).not.toContain(sq([3, 1]));
        }
    });

    it('自分の巣には入れないが、相手の巣には入れる', () => {
        const toEnemy = boardOf([[1, 3, 1, DOG]]);
        expect(targets(toEnemy, 1, sq([1, 3]))).toContain(DEN[2]);
        const own = boardOf([[1, 3, 2, DOG]]);
        expect(targets(own, 2, sq([1, 3]))).not.toContain(DEN[2]);
        const ownFirst = boardOf([[7, 3, 1, DOG]]);
        expect(targets(ownFirst, 1, sq([7, 3]))).not.toContain(DEN[1]);
    });

    it('駒のないマスからは動けず、相手の駒は動かせない', () => {
        const b = boardOf([[4, 0, 1, DOG], [4, 6, 2, DOG]]);
        expect(legalMoves(b, 1).every(m => m.from === sq([4, 0]))).toBe(true);
        expect(legalMoves(b, 2).every(m => m.from === sq([4, 6]))).toBe(true);
    });

    it('generateMoves と legalMoves は同じ手を出す', () => {
        const out = new Int32Array(512);
        for (const side of [1, 2]) {
            const n = generateMoves(startBoard(), side, out);
            expect(n).toBe(legalMoves(startBoard(), side).length);
        }
    });
});

describe('取り', () => {
    const cap = (a, b) => canCapture(makePiece(1, a), sq([2, 0]), makePiece(2, b), sq([2, 1]));

    it('強さ順に、同じか弱い駒を取れる。ネズミはゾウを取れ、ゾウはネズミを取れない', () => {
        for (let a = 1; a <= 8; a++) {
            for (let b = 1; b <= 8; b++) {
                let expected = a >= b;
                if (a === RAT && b === ELEPHANT) expected = true;
                if (a === ELEPHANT && b === RAT) expected = false;
                expect(cap(a, b), `${a} が ${b} を`).toBe(expected);
            }
        }
    });

    it('取る手には、取れる駒の種類が入る。取れない駒の上へは動けない', () => {
        const b = boardOf([[2, 0, 1, WOLF], [2, 1, 2, CAT], [1, 0, 2, LEOPARD]]);
        const moves = legalMoves(b, 1).filter(m => m.from === sq([2, 0]));
        expect(moves.find(m => m.to === sq([2, 1])).capture).toBe(CAT);
        expect(moves.some(m => m.to === sq([1, 0]))).toBe(false);
    });

    it('相手の罠の上の駒は強さ 0。どの駒にも取られる（ゾウにネズミも、ネズミにゾウも）', () => {
        // 後手の罠 (0,2) にいる先手のゾウは、後手のネズミに取られる
        expect(canCapture(makePiece(2, RAT), sq([0, 1]), makePiece(1, ELEPHANT), sq([0, 2]))).toBe(true);
        // 後手の罠にいる先手のライオンを、後手のネコが取れる
        expect(canCapture(makePiece(2, CAT), sq([1, 2]), makePiece(1, LION), sq([0, 2]))).toBe(true);
        // 自分の罠の上なら、ふつうの強さ
        expect(canCapture(makePiece(2, CAT), sq([1, 2]), makePiece(2, LION), sq([0, 2]))).toBe(false);
        expect(canCapture(makePiece(1, CAT), sq([0, 1]), makePiece(2, LION), sq([0, 2]))).toBe(false);
        // ゾウはネズミを取れないが、罠の上のネズミは取れる
        expect(canCapture(makePiece(2, ELEPHANT), sq([1, 2]), makePiece(1, RAT), sq([0, 2]))).toBe(true);
    });

    it('相手の罠の上の駒は弱いので、何も取れない（同じく 0 の駒だけ取れる）', () => {
        // 後手の罠にいる先手のライオン（強さ 0）は、隣の後手のネコを取れない
        expect(canCapture(makePiece(1, LION), sq([0, 2]), makePiece(2, CAT), sq([0, 1]))).toBe(false);
        // 先手のネズミが後手の罠にいるとき、ゾウを取れない
        expect(canCapture(makePiece(1, RAT), sq([0, 2]), makePiece(2, ELEPHANT), sq([0, 1]))).toBe(false);
    });

    it('川の中のネズミと陸の駒は、取り合えない。川の中のネズミ同士は取り合える', () => {
        const water = sq([3, 1]);
        const land = sq([2, 1]);
        expect(canCapture(makePiece(1, RAT), water, makePiece(2, ELEPHANT), land)).toBe(false);
        expect(canCapture(makePiece(1, RAT), water, makePiece(2, CAT), land)).toBe(false);
        expect(canCapture(makePiece(2, LION), land, makePiece(1, RAT), water)).toBe(false);
        expect(canCapture(makePiece(2, RAT), land, makePiece(1, RAT), water)).toBe(false);
        expect(canCapture(makePiece(1, RAT), water, makePiece(2, RAT), sq([3, 2]))).toBe(true);
        // 陸のネズミがゾウを取れる
        expect(canCapture(makePiece(1, RAT), land, makePiece(2, ELEPHANT), sq([2, 0]))).toBe(true);
        // 陸から川へ入る手では、取れない（川の中のネズミは動かない側から取られない）
        const b = boardOf([[2, 1, 1, RAT], [3, 1, 2, RAT]]);
        expect(targets(b, 1, sq([2, 1]))).not.toContain(sq([3, 1]));
    });
});

describe('川の跳び越え', () => {
    it('ライオンとトラは、川を縦（3マス）と横（2マス）に跳び越える。ほかの駒は跳べない', () => {
        for (const type of [LION, TIGER]) {
            const b = boardOf([[2, 1, 1, type]]);
            expect(targets(b, 1, sq([2, 1])), `${type} 縦`).toContain(sq([6, 1]));
            const h = boardOf([[3, 0, 1, type]]);
            expect(targets(h, 1, sq([3, 0]))).toContain(sq([3, 3]));
            const h2 = boardOf([[3, 3, 1, type]]);
            expect(targets(h2, 1, sq([3, 3])).filter(t => t === sq([3, 0]) || t === sq([3, 6])).length).toBe(2);
        }
        for (const type of [CAT, LEOPARD, ELEPHANT, WOLF, DOG, RAT]) {
            const b = boardOf([[2, 1, 1, type]]);
            expect(targets(b, 1, sq([2, 1])), `${type}`).not.toContain(sq([6, 1]));
        }
    });

    it('跳んだ先の相手の駒は取れる。取れない駒や自分の駒の上へは跳べない', () => {
        const b = boardOf([[3, 0, 1, LION], [3, 3, 2, DOG]]);
        expect(targets(b, 1, sq([3, 0]))).toContain(sq([3, 3]));
        const strong = boardOf([[3, 0, 1, TIGER], [3, 3, 2, LION]]);
        expect(targets(strong, 1, sq([3, 0]))).not.toContain(sq([3, 3]));
        const own = boardOf([[3, 0, 1, LION], [3, 3, 1, DOG]]);
        expect(targets(own, 1, sq([3, 0]))).not.toContain(sq([3, 3]));
    });

    it('川の中にネズミ（どちらの陣営でも）がいると跳べない', () => {
        for (const ratSide of [1, 2]) {
            const b = boardOf([[3, 0, 1, LION], [3, 1, ratSide, RAT]]);
            expect(targets(b, 1, sq([3, 0]))).not.toContain(sq([3, 3]));
            const v = boardOf([[2, 4, 1, TIGER], [4, 4, ratSide, RAT]]);
            expect(targets(v, 1, sq([2, 4]))).not.toContain(sq([6, 4]));
        }
    });

    it('川の中へ入ることはできない', () => {
        const b = boardOf([[3, 0, 1, LION]]);
        expect(targets(b, 1, sq([3, 0]))).not.toContain(sq([3, 1]));
    });
});

describe('一覧と局面の印', () => {
    it('boardAfter は取った駒を除いた新しい盤と、取った駒を返す', () => {
        const b = boardOf([[2, 0, 1, WOLF], [2, 1, 2, CAT]]);
        const { board, taken } = boardAfter(b, sq([2, 0]), sq([2, 1]));
        expect(taken).toBe(makePiece(2, CAT));
        expect(board[sq([2, 1])]).toBe(makePiece(1, WOLF));
        expect(board[sq([2, 0])]).toBe(0);
        expect(b[sq([2, 1])]).toBe(makePiece(2, CAT));
    });

    it('局面の印は、盤か手番が違えば変わる', () => {
        const b = startBoard();
        expect(positionHash(b, 1)).toBe(positionHash([...b], 1));
        expect(positionHash(b, 1)).not.toBe(positionHash(b, 2));
        const c = [...b];
        c[cellOf(4, 0)] = 1;
        expect(positionHash(c, 1)).not.toBe(positionHash(b, 1));
    });
});
