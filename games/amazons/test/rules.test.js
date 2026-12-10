import { describe, it, expect } from 'vitest';
import { initialBoard, startQueens, slideTargets, movedBoard, arrowTargets, moveError, played, hasMove, legalMoves, queensOf, movableQueens, coordName, normalizeSize, colorOf, RED, WHITE, ARROW } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

describe('最初の並び', () => {
    it('10×10：各自4つの女王を、d・g の列の端と、a・j の列の4段目（7段目）に置く', () => {
        const board = initialBoard(10);
        const names = (color) => queensOf(board, color).map(s => coordName(s, 10)).sort();
        expect(names(RED)).toEqual(['a4', 'd1', 'g1', 'j4']);
        expect(names(WHITE)).toEqual(['a7', 'd10', 'g10', 'j7']);
        expect(board.filter(v => v === ARROW)).toHaveLength(0);
    });

    it('8×8（入門）：各自4つの女王。上下・左右に対称', () => {
        const board = initialBoard(8);
        const names = (color) => queensOf(board, color).map(s => coordName(s, 8)).sort();
        expect(names(RED)).toEqual(['a3', 'c1', 'f1', 'h3']);
        expect(names(WHITE)).toEqual(['a6', 'c8', 'f8', 'h6']);
        const { [RED]: reds, [WHITE]: whites } = startQueens(8);
        expect(reds.map(s => 63 - s).sort((a, b) => a - b)).toEqual([...whites].sort((a, b) => a - b));
    });

    it('盤の大きさは 8 か 10。それ以外は 10', () => {
        expect([8, '8', 10, 9, undefined, 'x'].map(normalizeSize)).toEqual([8, 8, 10, 10, 10, 10]);
    });

    it('朱は先手の席の色', () => {
        expect(colorOf(0, 0)).toBe(RED);
        expect(colorOf(1, 0)).toBe(WHITE);
        expect(colorOf(1, 1)).toBe(RED);
    });
});

describe('女王の動き', () => {
    it('縦・横・斜めに、好きなだけ。盤の端まで', () => {
        const board = boardOf(8, [sq(0, 0, 8)], []);
        // 角からは、右 7・下 7・斜め 7
        expect(slideTargets(board, 8, sq(0, 0, 8))).toHaveLength(21);
        const center = boardOf(8, [sq(3, 3, 8)], []);
        expect(slideTargets(center, 8, sq(3, 3, 8))).toHaveLength(27);
    });

    it('ほかの駒や矢は飛び越せない（手前まで）', () => {
        const n = 8;
        const board = boardOf(n, [sq(4, 0, n)], [sq(4, 3, n)], [sq(2, 0, n)]);
        const targets = slideTargets(board, n, sq(4, 0, n));
        expect(targets).toContain(sq(4, 2, n));
        expect(targets).not.toContain(sq(4, 3, n));     // 白の女王の上には止まれない
        expect(targets).not.toContain(sq(4, 4, n));     // 飛び越せない
        expect(targets).toContain(sq(3, 0, n));
        expect(targets).not.toContain(sq(2, 0, n));     // 矢の上には止まれない
        expect(targets).not.toContain(sq(1, 0, n));
    });

    it('動いたあとの矢は、動く前のマスにも落とせ、動いた先を通り抜けて飛ぶこともない', () => {
        const n = 8;
        const from = sq(4, 0, n);
        const to = sq(4, 3, n);
        const board = boardOf(n, [from], []);
        const shots = arrowTargets(board, n, from, to);
        expect(shots).toContain(from);                  // 動く前のマスは空きになる
        expect(shots).toContain(sq(4, 7, n));
        expect(shots).not.toContain(to);
        // 動く前のマスの先まで、通り抜けられる
        expect(shots).toContain(sq(4, 0, n));
        expect(movedBoard(board, from, to)[to]).toBe(RED);
        expect(board[from]).toBe(RED);                  // 元の盤は変えない
    });
});

describe('手の検査', () => {
    const n = 8;
    const board = boardOf(n, [sq(4, 0, n)], [sq(0, 3, n)], [sq(4, 3, n)]);

    it('正しい手は null、正しくない手は理由を返す', () => {
        expect(moveError(board, n, RED, sq(4, 0, n), sq(4, 2, n), sq(1, 2, n))).toBe(null);
        expect(moveError(board, n, RED, sq(0, 3, n), sq(0, 4, n), sq(1, 4, n))).toMatch(/あなたの女王/);   // 相手の女王
        expect(moveError(board, n, RED, sq(4, 0, n), sq(4, 5, n), sq(1, 2, n))).toMatch(/動かせません/);   // 矢を飛び越す
        expect(moveError(board, n, RED, sq(4, 0, n), sq(3, 2, n), sq(1, 2, n))).toMatch(/動かせません/);   // 女王の動きではない
        expect(moveError(board, n, RED, sq(4, 0, n), sq(4, 2, n), sq(4, 5, n))).toMatch(/矢が届きません/); // 矢を飛び越す
        expect(moveError(board, n, RED, sq(4, 0, n), sq(4, 2, n), sq(2, 1, n))).toMatch(/矢が届きません/); // 直線ではない
        expect(moveError(board, n, RED, 64, 1, 2)).toMatch(/マス/);
        expect(moveError(board, n, RED, 1.5, 1, 2)).toMatch(/マス/);
    });

    it('動く前のマスへ矢を撃ち返せる', () => {
        expect(moveError(board, n, RED, sq(4, 0, n), sq(4, 2, n), sq(4, 0, n))).toBe(null);
    });

    it('played は、女王を動かして矢を置いた盤を新しく返す', () => {
        const next = played(board, sq(4, 0, n), sq(4, 2, n), sq(1, 2, n));
        expect(next[sq(4, 0, n)]).toBe(0);
        expect(next[sq(4, 2, n)]).toBe(RED);
        expect(next[sq(1, 2, n)]).toBe(ARROW);
        expect(board[sq(4, 0, n)]).toBe(RED);
    });
});

describe('動かせる女王', () => {
    it('まわりをふさがれた女王は動かせない。動かせる女王が1つもなければ hasMove は false', () => {
        const n = 6;
        const trapped = boardOf(n, [], [sq(0, 0, n)], [sq(0, 1, n), sq(1, 0, n), sq(1, 1, n)]);
        expect(slideTargets(trapped, n, sq(0, 0, n))).toEqual([]);
        expect(hasMove(trapped, n, WHITE)).toBe(false);
        expect(movableQueens(trapped, n, WHITE)).toEqual([]);
        const free = boardOf(n, [sq(5, 5, n)], [sq(0, 0, n)], [sq(0, 1, n), sq(1, 0, n), sq(1, 1, n)]);
        expect(hasMove(free, n, RED)).toBe(true);
        expect(hasMove(free, n, WHITE)).toBe(false);
    });

    it('女王が動けるなら、必ず矢も撃てる（動いてきた道を戻れる）', () => {
        const board = initialBoard(8);
        for (const move of legalMoves(board, 8, RED).slice(0, 400)) {
            expect(arrowTargets(board, 8, move.from, move.to).length).toBeGreaterThan(0);
        }
    });

    it('10×10 の最初の局面の手は 1000 手を超える', () => {
        expect(legalMoves(initialBoard(10), 10, RED).length).toBeGreaterThan(1000);
    });
});

describe('マスの名前', () => {
    it('列は左から a・b・c…、段は下から 1・2・3…', () => {
        expect(coordName(sq(9, 0), 10)).toBe('a1');
        expect(coordName(sq(0, 9), 10)).toBe('j10');
        expect(coordName(sq(0, 0, 8), 8)).toBe('a8');
        expect(coordName(sq(7, 7, 8), 8)).toBe('h1');
    });
});
