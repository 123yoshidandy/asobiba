import { describe, it, expect } from 'vitest';
import { normalizeSize, SIZES, DEFAULT_SIZE, stonesToPlace, winLineThrough, findWinningPlacement, coordName, centerOf, startBoard, countPieces, sideOfSeat } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

describe('盤の広さ', () => {
    it('15×15 と 19×19。知らない値は 15', () => {
        expect(SIZES).toEqual([15, 19]);
        expect(DEFAULT_SIZE).toBe(15);
        expect([15, '19', 19, 6, 'x', undefined, null].map(normalizeSize)).toEqual([15, 19, 19, 15, 15, 15, 15]);
        expect(startBoard(19)).toHaveLength(361);
        expect(centerOf(15)).toBe(sq([7, 7]));
        expect(centerOf(19)).toBe(9 * 19 + 9);
    });

    it('マスの呼び名は I を飛ばす（左から A、下から 1）', () => {
        expect(coordName(sq([14, 0]), 15)).toBe('A1');
        expect(coordName(sq([0, 14]), 15)).toBe('P15');
        expect(coordName(sq([7, 8]), 15)).toBe('J8');
    });

    it('黒の席は firstSeat で決まる', () => {
        expect(sideOfSeat(0, 0)).toBe(1);
        expect(sideOfSeat(1, 0)).toBe(2);
        expect(sideOfSeat(1, 1)).toBe(1);
    });
});

describe('置く石の数', () => {
    it('最初の1回は1個、そのあとは2個。空きが足りなければ空きの数', () => {
        expect(stonesToPlace(0, 225)).toBe(1);
        expect(stonesToPlace(1, 224)).toBe(2);
        expect(stonesToPlace(50, 1)).toBe(1);
        expect(stonesToPlace(50, 0)).toBe(0);
    });
});

describe('6個並びの判定', () => {
    const row = (c0, len, r = 7) => Array.from({ length: len }, (_, i) => [r, c0 + i]);

    it('横・縦・2つの斜めに6個並べば、並びを返す', () => {
        const h = boardOf(row(3, 6));
        expect(winLineThrough(h, sq([7, 5]), 1, 15)).toEqual(row(3, 6).map(rc => sq(rc)));
        const v = boardOf(Array.from({ length: 6 }, (_, i) => [2 + i, 4]));
        expect(winLineThrough(v, sq([4, 4]), 1, 15)).toHaveLength(6);
        const d1 = boardOf(Array.from({ length: 6 }, (_, i) => [1 + i, 1 + i]));
        expect(winLineThrough(d1, sq([3, 3]), 1, 15)).toHaveLength(6);
        const d2 = boardOf(Array.from({ length: 6 }, (_, i) => [1 + i, 8 - i]));
        expect(winLineThrough(d2, sq([2, 7]), 1, 15)).toHaveLength(6);
    });

    it('5個では勝ちでない。7個以上は勝ち（並び全部を返す）', () => {
        expect(winLineThrough(boardOf(row(3, 5)), sq([7, 5]), 1, 15)).toBeNull();
        expect(winLineThrough(boardOf(row(3, 7)), sq([7, 5]), 1, 15)).toHaveLength(7);
    });

    it('相手の石で切れていれば勝ちでない。端でも判定できる', () => {
        const cut = boardOf([...row(0, 3), ...row(4, 3)], [[7, 3]]);
        expect(winLineThrough(cut, sq([7, 1]), 1, 15)).toBeNull();
        const edge = boardOf(row(0, 6));
        expect(winLineThrough(edge, sq([7, 0]), 1, 15)).toHaveLength(6);
        const other = boardOf([], row(3, 6));
        expect(winLineThrough(other, sq([7, 5]), 1, 15)).toBeNull();
        expect(winLineThrough(other, sq([7, 5]), 2, 15)).toHaveLength(6);
    });
});

describe('1回で勝てる置き方', () => {
    it('4個並んで窓が空いていれば、2個で勝つ。5個なら残りの1個', () => {
        const four = boardOf([[7, 4], [7, 5], [7, 6], [7, 7]]);
        const win = findWinningPlacement(four, 1, 15);
        expect(win).toHaveLength(2);
        const five = boardOf([[7, 4], [7, 5], [7, 6], [7, 7], [7, 8]], [[7, 3]]);
        expect(findWinningPlacement(five, 1, 15)).toEqual([sq([7, 9])]);
    });

    it('3個以下・両端が相手の石でふさがれた4個は、勝てない', () => {
        expect(findWinningPlacement(boardOf([[7, 4], [7, 5], [7, 6]]), 1, 15)).toBeNull();
        const blocked = boardOf([[7, 4], [7, 5], [7, 6], [7, 7]], [[7, 3], [7, 8]]);
        expect(findWinningPlacement(blocked, 1, 15)).toBeNull();
        expect(countPieces(blocked)).toEqual({ 1: 4, 2: 2 });
    });
});
