import { describe, it, expect } from 'vitest';
import { RED, BLACK, KING, ADVISOR, ELEPHANT, HORSE, ROOK, CANNON, PAWN, startBoard, legalMoves, legalMovesFrom, pseudoMovesFrom, inCheck, hasLegalMove, kingSquare, piece, coordName, countPieces } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

const targets = (board, from) => legalMovesFrom(board, from).map(m => m.to).sort((a, b) => a - b);
const squares = (...cells) => cells.map(([r, c]) => sq(r, c)).sort((a, b) => a - b);
// 将を向き合わせない位置に置く（動きの検査用の脇役）
const kings = [[KING, RED, 9, 3], [KING, BLACK, 0, 5]];

describe('始めの並び', () => {
    it('9列×10行で、32駒（片側16）。赤が下、黒が上', () => {
        const board = startBoard();
        expect(board).toHaveLength(90);
        expect(countPieces(board)).toEqual({
            [RED]: { [KING]: 1, [ADVISOR]: 2, [ELEPHANT]: 2, [HORSE]: 2, [ROOK]: 2, [CANNON]: 2, [PAWN]: 5 },
            [BLACK]: { [KING]: 1, [ADVISOR]: 2, [ELEPHANT]: 2, [HORSE]: 2, [ROOK]: 2, [CANNON]: 2, [PAWN]: 5 }
        });
        expect(board[sq(9, 4)]).toBe(piece(KING, RED));
        expect(board[sq(0, 4)]).toBe(piece(KING, BLACK));
        expect(board[sq(7, 1)]).toBe(piece(CANNON, RED));
        expect(board[sq(3, 8)]).toBe(piece(PAWN, BLACK));
    });

    it('指せる手の数が、公式の値と一致する（深さ1・2・3 の perft：44・1920・79666）', () => {
        const perft = (b, side, d) => {
            if (d === 0) return 1;
            let n = 0;
            for (const m of legalMoves(b, side)) {
                const taken = b[m.to];
                b[m.to] = b[m.from];
                b[m.from] = 0;
                n += perft(b, 1 - side, d - 1);
                b[m.from] = b[m.to];
                b[m.to] = taken;
            }
            return n;
        };
        const board = startBoard();
        expect([1, 2, 3].map(d => perft(board, RED, d))).toEqual([44, 1920, 79666]);
    });

    it('マスの呼び名：左下が a1、右上が i10', () => {
        expect(coordName(sq(9, 0))).toBe('a1');
        expect(coordName(sq(0, 8))).toBe('i10');
        expect(coordName(sq(5, 4))).toBe('e5');
    });
});

describe('将・仕', () => {
    it('将は九宮の中を縦横に1マス。九宮から出られない', () => {
        // 黒の将が (0,3) にいるので、間に駒（卒）を置いて、向き合いにならないようにする
        expect(targets(boardOf([[KING, RED, 8, 4], [KING, BLACK, 0, 3], [PAWN, BLACK, 3, 3]]), sq(8, 4))).toEqual(squares([7, 4], [9, 4], [8, 3], [8, 5]));
        // 向き合いになる (8,3) へは動けない
        expect(targets(boardOf([[KING, RED, 8, 4], [KING, BLACK, 0, 3]]), sq(8, 4))).toEqual(squares([7, 4], [9, 4], [8, 5]));
        // 角：九宮の外へは出られない
        expect(targets(boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5]]), sq(9, 3))).toEqual(squares([8, 3], [9, 4]));
        expect(targets(boardOf([[KING, BLACK, 0, 3], [KING, RED, 9, 5]]), sq(0, 3))).toEqual(squares([1, 3], [0, 4]));
    });

    it('仕は九宮の中を斜めに1マス（中央からは4か所、角からは中央だけ）', () => {
        expect(targets(boardOf([[KING, RED, 9, 4], [KING, BLACK, 0, 3], [ADVISOR, RED, 8, 4]]), sq(8, 4))).toEqual(squares([7, 3], [7, 5], [9, 3], [9, 5]));
        expect(targets(boardOf([[KING, RED, 9, 4], [KING, BLACK, 0, 3], [ADVISOR, RED, 9, 3]]), sq(9, 3))).toEqual(squares([8, 4]));
    });
});

describe('相（象）', () => {
    it('斜めに2マス。間の点に駒があると動けない', () => {
        const free = boardOf([...kings, [ELEPHANT, RED, 7, 2]]);
        expect(targets(free, sq(7, 2))).toEqual(squares([5, 0], [5, 4], [9, 0], [9, 4]));
        const blocked = boardOf([...kings, [ELEPHANT, RED, 7, 2], [PAWN, BLACK, 6, 3]]);
        expect(targets(blocked, sq(7, 2))).toEqual(squares([5, 0], [9, 0], [9, 4]));
    });

    it('河を渡れない（赤は下の半分、黒は上の半分）', () => {
        expect(targets(boardOf([...kings, [ELEPHANT, RED, 5, 2]]), sq(5, 2))).toEqual(squares([7, 0], [7, 4]));
        expect(targets(boardOf([...kings, [ELEPHANT, BLACK, 4, 2]]), sq(4, 2))).toEqual(squares([2, 0], [2, 4]));
    });
});

describe('馬', () => {
    it('日の字に8か所。足（最初の1マス）が塞がると、その向きの2か所へ動けない', () => {
        const free = boardOf([...kings, [HORSE, RED, 6, 3]]);
        expect(targets(free, sq(6, 3))).toEqual(squares([4, 2], [4, 4], [5, 1], [5, 5], [7, 1], [7, 5], [8, 2], [8, 4]));
        // 上の足を塞ぐと、上向きの (4,2)・(4,4) が消える
        const blocked = boardOf([...kings, [HORSE, RED, 6, 3], [PAWN, RED, 5, 3]]);
        expect(targets(blocked, sq(6, 3))).toEqual(squares([5, 1], [5, 5], [7, 1], [7, 5], [8, 2], [8, 4]));
    });

    it('相手の駒がある先は取れる。味方の駒がある先へは動けない', () => {
        const board = boardOf([...kings, [HORSE, RED, 6, 3], [PAWN, BLACK, 4, 2], [PAWN, RED, 4, 4]]);
        const moves = legalMovesFrom(board, sq(6, 3));
        expect(moves.find(m => m.to === sq(4, 2)).capture).toBe(piece(PAWN, BLACK));
        expect(moves.some(m => m.to === sq(4, 4))).toBe(false);
    });
});

describe('車', () => {
    it('縦横に、駒に当たるまで。相手の駒は取れ、その先へは進めない。味方の駒の手前まで', () => {
        const board = boardOf([...kings, [ROOK, RED, 6, 2], [PAWN, RED, 3, 2], [HORSE, BLACK, 6, 6]]);
        const list = targets(board, sq(6, 2));
        expect(list).toContain(sq(4, 2));
        expect(list).not.toContain(sq(3, 2));      // 味方の駒
        expect(list).toContain(sq(6, 6));          // 取る
        expect(list).not.toContain(sq(6, 7));      // 取った駒の先
        expect(list).toContain(sq(6, 0));
        expect(list).toContain(sq(9, 2));
    });
});

describe('炮（砲）', () => {
    it('取らない動きは車と同じ（駒を飛び越せない）', () => {
        const board = boardOf([...kings, [CANNON, RED, 6, 1], [PAWN, RED, 6, 4]]);
        const list = targets(board, sq(6, 1));
        expect(list).toContain(sq(6, 3));
        expect(list).not.toContain(sq(6, 4));
        expect(list).not.toContain(sq(6, 5));
    });

    it('取るときは、間にちょうど1つ（味方でも相手でも）の駒を挟む', () => {
        const screened = boardOf([...kings, [CANNON, RED, 6, 1], [PAWN, RED, 6, 4], [HORSE, BLACK, 6, 7]]);
        expect(legalMovesFrom(screened, sq(6, 1)).find(m => m.to === sq(6, 7)).capture).toBe(piece(HORSE, BLACK));
        const enemyScreen = boardOf([...kings, [CANNON, RED, 6, 1], [PAWN, BLACK, 6, 4], [HORSE, BLACK, 6, 7]]);
        expect(targets(enemyScreen, sq(6, 1))).toContain(sq(6, 7));
        // 間に駒がない：取れない
        const bare = boardOf([...kings, [CANNON, RED, 6, 1], [HORSE, BLACK, 6, 7]]);
        expect(targets(bare, sq(6, 1))).not.toContain(sq(6, 7));
        // 間に2つ：取れない
        const two = boardOf([...kings, [CANNON, RED, 6, 1], [PAWN, RED, 6, 3], [PAWN, RED, 6, 4], [HORSE, BLACK, 6, 7]]);
        expect(targets(two, sq(6, 1))).not.toContain(sq(6, 7));
        // 隣の駒は、挟まずには取れない
        const adjacent = boardOf([...kings, [CANNON, RED, 6, 1], [HORSE, BLACK, 6, 2]]);
        expect(targets(adjacent, sq(6, 1))).not.toContain(sq(6, 2));
    });

    it('間の駒の向こうの、最初の相手の駒だけを取れる（その先は取れない）', () => {
        const board = boardOf([...kings, [CANNON, RED, 6, 1], [PAWN, RED, 6, 3], [HORSE, BLACK, 6, 5], [ROOK, BLACK, 6, 7]]);
        const list = targets(board, sq(6, 1));
        expect(list).toContain(sq(6, 5));
        expect(list).not.toContain(sq(6, 7));
    });
});

describe('兵（卒）', () => {
    it('河を渡る前は前に1マスだけ。後ろ・横へは動けない', () => {
        expect(targets(boardOf([...kings, [PAWN, RED, 6, 4]]), sq(6, 4))).toEqual(squares([5, 4]));
        expect(targets(boardOf([...kings, [PAWN, BLACK, 3, 4]]), sq(3, 4))).toEqual(squares([4, 4]));
    });

    it('河を渡ったら、前と横に1マス（後ろへは戻れない）', () => {
        expect(targets(boardOf([...kings, [PAWN, RED, 4, 4]]), sq(4, 4))).toEqual(squares([3, 4], [4, 3], [4, 5]));
        expect(targets(boardOf([...kings, [PAWN, BLACK, 5, 4]]), sq(5, 4))).toEqual(squares([6, 4], [5, 3], [5, 5]));
        // 盤の端：横は片側だけ
        expect(targets(boardOf([...kings, [PAWN, RED, 4, 0]]), sq(4, 0))).toEqual(squares([3, 0], [4, 1]));
    });

    it('相手の最奥の行では、横にだけ動ける', () => {
        expect(targets(boardOf([...kings, [PAWN, RED, 0, 4]]), sq(0, 4))).toEqual(squares([0, 3], [0, 5]));
    });
});

describe('王手と、指せない手', () => {
    it('車・馬・炮・兵が将を狙うと王手', () => {
        const base = [[KING, RED, 9, 3], [KING, BLACK, 0, 4]];
        expect(inCheck(boardOf([...base, [ROOK, RED, 4, 4]]), BLACK)).toBe(true);
        expect(inCheck(boardOf([...base, [ROOK, RED, 4, 4], [PAWN, BLACK, 2, 4]]), BLACK)).toBe(false);   // 間に駒
        expect(inCheck(boardOf([...base, [HORSE, RED, 2, 3]]), BLACK)).toBe(true);
        expect(inCheck(boardOf([...base, [HORSE, RED, 2, 3], [PAWN, BLACK, 1, 3]]), BLACK)).toBe(false);  // 馬の足
        expect(inCheck(boardOf([...base, [CANNON, RED, 5, 4], [PAWN, BLACK, 2, 4]]), BLACK)).toBe(true);
    });

    it('炮は、間に駒がないと王手にならない', () => {
        const base = [[KING, RED, 9, 3], [KING, BLACK, 0, 4]];
        expect(inCheck(boardOf([...base, [CANNON, RED, 5, 4]]), BLACK)).toBe(false);
        expect(inCheck(boardOf([...base, [CANNON, RED, 5, 4], [PAWN, BLACK, 2, 4]]), BLACK)).toBe(true);
        expect(inCheck(boardOf([...base, [CANNON, RED, 5, 4], [PAWN, BLACK, 2, 4], [PAWN, BLACK, 1, 4]]), BLACK)).toBe(false);
    });

    it('兵は、前からと（河を渡ったあとの）横から将を取れる', () => {
        const base = [[KING, RED, 9, 3], [KING, BLACK, 0, 4]];
        expect(inCheck(boardOf([...base, [PAWN, RED, 1, 4]]), BLACK)).toBe(true);
        expect(inCheck(boardOf([...base, [PAWN, RED, 0, 3]]), BLACK)).toBe(true);
        expect(inCheck(boardOf([...base, [PAWN, RED, 1, 3]]), BLACK)).toBe(false);   // 斜めからは取れない
        expect(inCheck(boardOf([...base, [PAWN, BLACK, 8, 3]]), RED)).toBe(true);
    });

    it('2つの将が、間に駒のないまま向き合うのは王手（指せない）', () => {
        const board = boardOf([[KING, RED, 9, 4], [KING, BLACK, 0, 4]]);
        expect(inCheck(board, RED)).toBe(true);
        expect(inCheck(board, BLACK)).toBe(true);
        // 間に駒があれば向き合いではない
        expect(inCheck(boardOf([[KING, RED, 9, 4], [KING, BLACK, 0, 4], [PAWN, RED, 5, 4]]), RED)).toBe(false);
    });

    it('間の駒が筋から外れて将を向き合わせる手は指せない（車は縦にだけ動ける）', () => {
        const board = boardOf([[KING, RED, 9, 4], [KING, BLACK, 0, 4], [ROOK, RED, 5, 4]]);
        const list = targets(board, sq(5, 4));
        expect(list.every(to => to % 9 === 4)).toBe(true);
        expect(list).toContain(sq(1, 4));
    });

    it('王手のときは、王手を外す手だけが指せる（逃げる・取る・塞ぐ）', () => {
        // 黒の将が、赤の車（4,4）に王手されている。将は横へ、車は黒の車（2,0）で塞ぐ・取ることも…
        const board = boardOf([[KING, BLACK, 0, 4], [KING, RED, 9, 3], [ROOK, RED, 4, 4], [ROOK, BLACK, 2, 0], [PAWN, BLACK, 7, 7]]);
        expect(inCheck(board, BLACK)).toBe(true);
        const moves = legalMoves(board, BLACK).map(m => `${m.from}-${m.to}`).sort();
        // 将は (0,5) へ逃げる（(1,4) は車の筋のまま、(0,3) は赤の将と向き合う）、車は (2,4) へ入って塞ぐ。卒の動きなど、王手を外さない手は含まれない
        expect(moves).toEqual([`${sq(0, 4)}-${sq(0, 5)}`, `${sq(2, 0)}-${sq(2, 4)}`].sort());
        expect(hasLegalMove(board, BLACK)).toBe(true);
    });

    it('将のマスを探せる', () => {
        const board = startBoard();
        expect(kingSquare(board, RED)).toBe(sq(9, 4));
        expect(kingSquare(board, BLACK)).toBe(sq(0, 4));
    });

    it('pseudoMovesFrom は王手を見ない（規則どおりの動きだけ）', () => {
        const board = boardOf([[KING, RED, 9, 4], [KING, BLACK, 0, 4], [ROOK, RED, 5, 4]]);
        expect(pseudoMovesFrom(board, sq(5, 4), []).some(to => to % 9 !== 4)).toBe(true);
    });
});
