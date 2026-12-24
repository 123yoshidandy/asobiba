import { describe, it, expect } from 'vitest';
import { SIZES, ATTACKER, DEFENDER, KING, ATK, DEF, startBoard, destinationsFrom, capturesOf, kingCaptured, legalMoves, countPieces, normalizeSize, sideOfSeat, coordName, throneOf, cornersOf, positionHash } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

const dests = (board, from, n = 11) => destinationsFrom(board, n, from).sort((a, b) => a - b);

describe('盤の大きさ', () => {
    it('7・9・11 だけ。知らない値は 11', () => {
        expect(SIZES).toEqual([7, 9, 11]);
        expect([9, '9', 11, '11'].map(normalizeSize)).toEqual([9, 9, 11, 11]);
        expect([5, null, undefined, 'x'].map(normalizeSize)).toEqual([11, 11, 11, 11]);
    });

    it('始めの並び：王は中央、守り手は十字、攻め手は各辺（11×11 は 24＋12＋王、9×9 は 16＋8＋王）', () => {
        for (const [n, a, d] of [[11, 24, 12], [9, 16, 8]]) {
            const board = startBoard(n);
            expect(board).toHaveLength(n * n);
            expect(countPieces(board)).toEqual({ attackers: a, defenders: d });
            expect(board[throneOf(n)]).toBe(KING);
            expect(board.filter(v => v === KING)).toHaveLength(1);
            cornersOf(n).forEach(c => expect(board[c]).toBe(0));
            // 上下左右（90度回しても同じ）
            const rot = Array(n * n).fill(0);
            board.forEach((v, i) => { rot[(i % n) * n + (n - 1 - Math.floor(i / n))] = v; });
            expect(rot).toEqual(board);
        }
    });

    it('呼び名と席の陣営', () => {
        expect(coordName(sq([10, 0]), 11)).toBe('A1');
        expect(sideOfSeat(0, 0)).toBe(ATK);
        expect(sideOfSeat(0, 1)).toBe(DEF);
    });
});

describe('駒の動き', () => {
    it('縦横にいくらでも進める。ほかの駒の手前までで、飛び越えられない', () => {
        const board = boardOf(11, [[4, 8], [1, 3]], [[4, 3]]);
        const list = dests(board, sq([4, 3]));
        expect(list).toContain(sq([4, 7]));
        expect(list).not.toContain(sq([4, 8]));
        expect(list).not.toContain(sq([4, 9]));
        expect(list).toContain(sq([2, 3]));
        expect(list).not.toContain(sq([1, 3]));
        expect(list).toContain(sq([4, 0]));
        expect(list).not.toContain(sq([5, 4]));   // 斜めには動けない
    });

    it('角と玉座に止まれるのは王だけ。空の玉座は王以外も通り抜けられる', () => {
        const throne = sq([5, 5]);
        const atk = boardOf(11, [[5, 1]]);
        const list = dests(atk, sq([5, 1]));
        expect(list).not.toContain(throne);
        expect(list).toContain(sq([5, 6]));      // 通り抜けた先
        expect(list).toContain(sq([5, 10]));
        const edge = boardOf(11, [[0, 4]]);
        expect(dests(edge, sq([0, 4]))).not.toContain(sq([0, 0]));
        expect(dests(edge, sq([0, 4]))).toContain(sq([0, 1]));
        const king = boardOf(11, [], [], [5, 1]);
        expect(dests(king, sq([5, 1]))).toContain(throne);
        const kingEdge = boardOf(11, [], [], [0, 4]);
        expect(dests(kingEdge, sq([0, 4]))).toContain(sq([0, 0]));
        expect(dests(kingEdge, sq([0, 4]))).toContain(sq([0, 10]));
    });

    it('玉座に王がいるあいだは、ほかの駒は通れない', () => {
        const board = boardOf(11, [[5, 1]], [], [5, 5]);
        expect(dests(board, sq([5, 1]))).not.toContain(sq([5, 6]));
    });
});

describe('取り', () => {
    it('2つの駒で縦か横から挟むと取れる。自分から挟まれる場所に入っても取られない', () => {
        const board = boardOf(11, [[4, 2], [7, 4]], [[4, 3]]);
        expect(capturesOf(board, 11, sq([7, 4]), sq([4, 4]))).toEqual([sq([4, 3])]);
        // 守り手が、攻め手2つの間に入っても取られない
        const between = boardOf(11, [[4, 2], [4, 4]], [[7, 3]]);
        expect(capturesOf(between, 11, sq([7, 3]), sq([4, 3]))).toEqual([]);
        // 縦も
        const v2 = boardOf(11, [[2, 6], [4, 3]], [[3, 6]]);
        expect(capturesOf(v2, 11, sq([4, 3]), sq([4, 6]))).toEqual([sq([3, 6])]);
    });

    it('一度に2つ以上取れる', () => {
        const board = boardOf(11, [[4, 1], [4, 5], [7, 3]], [[4, 2], [4, 4]]);
        // (7,3) → (4,3)：左の (4,2) は (4,1) との間、右の (4,4) は (4,5) との間
        expect(capturesOf(board, 11, sq([7, 3]), sq([4, 3])).sort()).toEqual([sq([4, 2]), sq([4, 4])].sort());
    });

    it('角は、どちらの陣営にも敵のマス。角の隣の駒は、反対側に1つ置かれるだけで取れる', () => {
        const atk = boardOf(11, [[0, 1]], [[3, 2]]);
        expect(capturesOf(atk, 11, sq([3, 2]), sq([0, 2]))).toEqual([sq([0, 1])]);
        const def = boardOf(11, [[3, 2]], [[0, 1]]);
        expect(capturesOf(def, 11, sq([3, 2]), sq([0, 2]))).toEqual([sq([0, 1])]);
    });

    it('空の玉座は敵のマス。王がいるあいだは、王が味方の駒として数えられる', () => {
        // 空の玉座の隣の守り手を、攻め手が反対側から取る：(5,6) の守り手を (5,7) の攻め手が、空の玉座 (5,5) との間で挟む
        const empty = boardOf(11, [[1, 7]], [[5, 6]]);
        expect(capturesOf(empty, 11, sq([1, 7]), sq([5, 7]))).toEqual([sq([5, 6])]);
        // 王が玉座にいるときは、守り手は取られない
        const withKing = boardOf(11, [[1, 7]], [[5, 6]], [5, 5]);
        expect(capturesOf(withKing, 11, sq([1, 7]), sq([5, 7]))).toEqual([]);
        // 王が玉座にいるとき、攻め手は王と守り手に挟まれて取られる
        const sandwiched = boardOf(11, [[5, 4]], [[1, 3]], [5, 5]);
        expect(capturesOf(sandwiched, 11, sq([1, 3]), sq([5, 3]))).toEqual([sq([5, 4])]);
        // 空の玉座は、攻め手も取れる（攻め手 (5,4) を、守り手が (5,3) から挟む）
        const emptyThrone = boardOf(11, [[5, 4]], [[1, 3]]);
        expect(capturesOf(emptyThrone, 11, sq([1, 3]), sq([5, 3]))).toEqual([sq([5, 4])]);
    });

    it('王は挟む役もできるが、2つの駒に挟まれても取られない', () => {
        // 王を味方に、(4,2) の攻め手を挟む：王 (4,3)、守り手が (4,1) に入る
        const kingAnvil = boardOf(11, [[4, 2]], [[8, 1]], [4, 3]);
        expect(capturesOf(kingAnvil, 11, sq([8, 1]), sq([4, 1]))).toEqual([sq([4, 2])]);
        // 王の左右を攻め手2つで挟んでも、王は取られない
        const sandwiched = boardOf(11, [[4, 2], [7, 4]], [], [4, 3]);
        expect(capturesOf(sandwiched, 11, sq([7, 4]), sq([4, 4]))).toEqual([]);
        // 王が動かして挟むこともできる
        const kingMove = boardOf(11, [[4, 5]], [[4, 7]], [8, 4]);
        expect(capturesOf(kingMove, 11, sq([8, 4]), sq([4, 4]))).toEqual([]);
        const kingMove2 = boardOf(11, [[4, 5]], [[4, 6]], [8, 4]);
        kingMove2[sq([4, 6])] = DEFENDER;
        expect(capturesOf(kingMove2, 11, sq([8, 4]), sq([4, 4]))).toEqual([sq([4, 5])]);
    });
});

describe('王を取る', () => {
    it('王の上下左右がすべて攻め手なら取られる。3つだけでは取られない', () => {
        const three = boardOf(11, [[2, 4], [3, 3], [3, 5]], [], [3, 4]);
        expect(kingCaptured(three, 11, sq([3, 4]), sq([3, 3]))).toBe(false);
        const four = boardOf(11, [[2, 4], [3, 3], [3, 5], [4, 4]], [], [3, 4]);
        expect(kingCaptured(four, 11, sq([3, 4]), sq([4, 4]))).toBe(true);
        // 守り手が1か所にいれば取られない
        const guarded = boardOf(11, [[2, 4], [3, 3], [3, 5]], [[4, 4]], [3, 4]);
        expect(kingCaptured(guarded, 11, sq([3, 4]), sq([3, 3]))).toBe(false);
    });

    it('盤の端は壁として数える（端の王は3方向で取れる）', () => {
        const board = boardOf(11, [[0, 3], [0, 5], [1, 4]], [], [0, 4]);
        expect(kingCaptured(board, 11, sq([0, 4]), sq([1, 4]))).toBe(true);
    });

    it('玉座の隣の王は、空の玉座を囲みの1つに数える。玉座の上の王は4方向とも攻め手が必要', () => {
        const next = boardOf(11, [[4, 4], [6, 4], [5, 3]], [], [5, 4]);
        expect(kingCaptured(next, 11, sq([5, 4]), sq([5, 3]))).toBe(true);
        const onThrone = boardOf(11, [[4, 5], [6, 5], [5, 4]], [], [5, 5]);
        expect(kingCaptured(onThrone, 11, sq([5, 5]), sq([5, 4]))).toBe(false);
        const full = boardOf(11, [[4, 5], [6, 5], [5, 4], [5, 6]], [], [5, 5]);
        expect(kingCaptured(full, 11, sq([5, 5]), sq([5, 6]))).toBe(true);
    });

    it('動かした駒が王の隣でなければ、王は取られない（王から囲みに入っても取られない）', () => {
        const board = boardOf(11, [[2, 4], [3, 3], [3, 5], [4, 4]], [], [3, 4]);
        expect(kingCaptured(board, 11, sq([3, 4]), sq([9, 9]))).toBe(false);
    });
});

describe('手の一覧と局面の印', () => {
    it('始めの局面の攻め手の手は、取る手が1つもない。手は縦横だけ', () => {
        const board = startBoard(11);
        const moves = legalMoves(board, 11, ATK);
        expect(moves.length).toBeGreaterThan(50);
        expect(moves.every(m => m.capture === 0)).toBe(true);
        expect(moves.every(m => (m.from % 11 === m.to % 11) || Math.floor(m.from / 11) === Math.floor(m.to / 11))).toBe(true);
    });

    it('局面の印：同じ盤・同じ手番なら同じ、手番か駒が違えば別', () => {
        const a = startBoard(11);
        const b = [...a];
        expect(positionHash(a, ATK)).toBe(positionHash(b, ATK));
        expect(positionHash(a, ATK)).not.toBe(positionHash(a, DEF));
        b[0] = ATTACKER;
        expect(positionHash(a, ATK)).not.toBe(positionHash(b, ATK));
    });
});

describe('7×7（ブランドゥブ）', () => {
    it('王と守り手4つは中央の十字、攻め手8つは各辺の中ほどに2つずつ', () => {
        const board = startBoard(7);
        expect(countPieces(board)).toEqual({ attackers: 8, defenders: 4 });
        expect(board[throneOf(7)]).toBe(KING);
        expect([3, 10, 21, 22, 26, 27, 38, 45].every(i => board[i] === ATTACKER)).toBe(true);
        expect([17, 23, 25, 31].every(i => board[i] === DEFENDER)).toBe(true);
    });

    it('玉座の外の王は2方向で取れ、玉座の王は4方向いる', () => {
        const board = Array(49).fill(0);
        board[8] = KING; board[7] = ATTACKER; board[9] = ATTACKER;
        expect(kingCaptured(board, 7, 8, 9)).toBe(true);
        board[9] = 0; board[1] = ATTACKER;
        expect(kingCaptured(board, 7, 8, 1)).toBe(false);
        const home = Array(49).fill(0);
        home[24] = KING; home[23] = ATTACKER; home[25] = ATTACKER;
        expect(kingCaptured(home, 7, 24, 25)).toBe(false);
    });
});
