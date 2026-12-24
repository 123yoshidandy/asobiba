import { describe, it, expect } from 'vitest';
import { SIZE, CELLS, CENTER, BLACK, WHITE, capturesAt, lineThrough, findLine, legalMoves, allowedByRestrict, centerDist, countStones, coordName, cellOf, emptyBoard } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

describe('盤', () => {
    it('19×19 で、中央は (9, 9)', () => {
        expect(SIZE).toBe(19);
        expect(CELLS).toBe(361);
        expect(CENTER).toBe(cellOf(9, 9));
    });

    it('呼び名は碁盤と同じ（列は I を飛ばして A〜T、行は下から）', () => {
        expect(coordName(cellOf(18, 0))).toBe('A1');
        expect(coordName(cellOf(0, 18))).toBe('T19');
        expect(coordName(CENTER)).toBe('K10');
        const names = new Set(Array.from({ length: CELLS }, (_, i) => coordName(i)));
        expect(names.size).toBe(CELLS);
    });
});

describe('挟んで取る', () => {
    it('ちょうど2つの並びを両側から挟むと取れる（横・縦・斜めのどの向きでも）', () => {
        // 横：黒 白 白 [黒を置く]
        expect(capturesAt(boardOf([[9, 5]], [[9, 6], [9, 7]]), sq([9, 8]), BLACK).sort()).toEqual([sq([9, 6]), sq([9, 7])].sort());
        // 縦
        expect(capturesAt(boardOf([[5, 9]], [[6, 9], [7, 9]]), sq([8, 9]), BLACK)).toHaveLength(2);
        // 右下がりの斜め、右上がりの斜め
        expect(capturesAt(boardOf([[5, 5]], [[6, 6], [7, 7]]), sq([8, 8]), BLACK)).toHaveLength(2);
        expect(capturesAt(boardOf([[5, 9]], [[6, 8], [7, 7]]), sq([8, 6]), BLACK)).toHaveLength(2);
        // 向きが逆（置く石が上や左の側）でも取れる
        expect(capturesAt(boardOf([[9, 8]], [[9, 6], [9, 7]]), sq([9, 5]), BLACK)).toHaveLength(2);
    });

    it('白が黒を挟む場合も同じ', () => {
        expect(capturesAt(boardOf([[9, 6], [9, 7]], [[9, 5]]), sq([9, 8]), WHITE)).toHaveLength(2);
    });

    it('3つ以上の並びと、1つだけは取れない。端が空いていても、自分の石でなければ取れない', () => {
        expect(capturesAt(boardOf([[9, 5]], [[9, 6], [9, 7], [9, 8]]), sq([9, 9]), BLACK)).toHaveLength(0);
        expect(capturesAt(boardOf([[9, 5]], [[9, 6]]), sq([9, 7]), BLACK)).toHaveLength(0);
        expect(capturesAt(boardOf([], [[9, 6], [9, 7]]), sq([9, 8]), BLACK)).toHaveLength(0);
        // 間に空きがある（白 空き 白）は並びではない
        expect(capturesAt(boardOf([[9, 4]], [[9, 5], [9, 7]]), sq([9, 8]), BLACK)).toHaveLength(0);
    });

    it('1手で2方向の取りができる', () => {
        // 十字の中心 (9,9) に黒を置くと、横の2つ（9,7 と 9,8）と縦の2つ（8,9 と 7,9）を同時に取る
        const cross = boardOf([[9, 6], [6, 9]], [[9, 7], [9, 8], [8, 9], [7, 9]]);
        expect(capturesAt(cross, sq([9, 9]), BLACK)).toHaveLength(4);
    });

    it('盤の端をはみ出して数えない', () => {
        expect(capturesAt(boardOf([], [[0, 1], [0, 2]]), sq([0, 0]), BLACK)).toHaveLength(0);
        expect(capturesAt(boardOf([[18, 17]], [[18, 16], [18, 15]]), sq([18, 18]), BLACK)).toHaveLength(0);
    });
});

describe('5つ並び', () => {
    it('4つでは勝てず、5つで並びが返る（斜めも）', () => {
        expect(lineThrough(boardOf([[9, 5], [9, 6], [9, 7], [9, 8]]), sq([9, 8]), BLACK)).toBeNull();
        const five = lineThrough(boardOf([[9, 5], [9, 6], [9, 7], [9, 8], [9, 9]]), sq([9, 7]), BLACK);
        expect(five).toHaveLength(5);
        expect(lineThrough(boardOf([[3, 3], [4, 4], [5, 5], [6, 6], [7, 7]]), sq([5, 5]), BLACK)).toHaveLength(5);
        expect(lineThrough(boardOf([[3, 7], [4, 6], [5, 5], [6, 4], [7, 3]]), sq([3, 7]), BLACK)).toHaveLength(5);
    });

    it('6つ以上でもよい。相手の石で途切れていれば数えない', () => {
        expect(lineThrough(boardOf([[9, 4], [9, 5], [9, 6], [9, 7], [9, 8], [9, 9]]), sq([9, 6]), BLACK)).toHaveLength(6);
        expect(lineThrough(boardOf([[9, 4], [9, 5], [9, 7], [9, 8], [9, 9]], [[9, 6]]), sq([9, 5]), BLACK)).toBeNull();
    });

    it('盤全体から探せる', () => {
        expect(findLine(boardOf([[2, 2], [3, 2], [4, 2], [5, 2], [6, 2]]), BLACK)).toHaveLength(5);
        expect(findLine(boardOf([[2, 2], [3, 2]]), BLACK)).toBeNull();
        expect(findLine(emptyBoard(), WHITE)).toBeNull();
    });
});

describe('先手の制限（トーナメントルール）', () => {
    it('制限なしなら、どこでも置ける', () => {
        expect(legalMoves(emptyBoard(), 0, 'none')).toHaveLength(CELLS);
        expect(allowedByRestrict('none', 2, CENTER)).toBe(true);
    });

    it('1手目は中央だけ', () => {
        expect(legalMoves(emptyBoard(), 0, 'tournament')).toEqual([CENTER]);
    });

    it('先手の2手目（全体の3手目）は、中央から縦横どちらかが3以上離れたところだけ', () => {
        const board = boardOf([[9, 9]], [[8, 8]]);
        const moves = legalMoves(board, 2, 'tournament');
        moves.forEach(s => expect(centerDist(s)).toBeGreaterThanOrEqual(3));
        expect(moves).not.toContain(sq([9, 11]));   // 中央から2マス
        expect(moves).toContain(sq([9, 12]));        // 中央から3マス
        expect(moves).toContain(sq([6, 6]));
        // 後手の1手と、先手の3手目以降は制限なし
        expect(legalMoves(boardOf([[9, 9]]), 1, 'tournament')).toHaveLength(CELLS - 1);
        expect(allowedByRestrict('tournament', 4, sq([9, 10]))).toBe(true);
    });
});

describe('石の数', () => {
    it('黒・白・空きを数える', () => {
        expect(countStones(boardOf([[1, 1], [2, 2]], [[3, 3]]))).toEqual({ black: 2, white: 1, empty: CELLS - 3 });
    });
});

describe('取られた交点の印', () => {
    it('taken の空いた交点に印が付き、石があれば付かない', async () => {
        const { boardSvg } = await import('../public/js/board-svg.js');
        const board = Array(19 * 19).fill(0);
        board[1] = 1;
        expect(boardSvg({ board, taken: [0, 1] }).match(/class="taken"/g)).toHaveLength(1);
        expect(boardSvg({ board })).not.toContain('class="taken"');
    });
});
