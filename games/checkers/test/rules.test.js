import { describe, it, expect } from 'vitest';
import {
    initialBoard, legalMoves, applyMove, countPieces, sqName, sqOf, isPlayable, colorOf, RED, WHITE, RED_MAN, WHITE_MAN, RED_KING, WHITE_KING
} from '../public/js/rules.js';
import { perft } from '../public/js/engine.js';
import { sceneMoves, SCENES } from '../public/js/help-pictures.js';
import { boardFrom } from './helpers.js';

const names = (moves) => moves.map(m => m.path.map(sqName).join('-')).sort();

describe('盤と最初の配置', () => {
    it('マスの名前：a1 が左下、h8 が右上。暗いマスは (行+列) が奇数', () => {
        expect(sqName(56)).toBe('a1');
        expect(sqName(7)).toBe('h8');
        expect(sqName(0)).toBe('a8');
        expect(sqOf('c3')).toBe(5 * 8 + 2);
        for (let sq = 0; sq < 64; sq++) expect(sqOf(sqName(sq))).toBe(sq);
        expect(isPlayable(sqOf('a1'))).toBe(true);
        expect(isPlayable(sqOf('b1'))).toBe(false);
    });

    it('12個ずつの駒が、暗いマスだけに並ぶ。赤が下', () => {
        const board = initialBoard();
        expect(countPieces(board)).toEqual({ red: 12, white: 12, redKings: 0, whiteKings: 0 });
        board.forEach((p, sq) => { if (p) expect(isPlayable(sq)).toBe(true); });
        expect(board[sqOf('a1')]).toBe(RED_MAN);
        expect(board[sqOf('b8')]).toBe(WHITE_MAN);
        expect(colorOf(0, 0)).toBe(RED);
        expect(colorOf(0, 1)).toBe(WHITE);
    });

    it('最初に赤が指せる手は7つ（前の段の駒だけ）', () => {
        const moves = legalMoves(initialBoard(), RED);
        expect(moves).toHaveLength(7);
        expect(names(moves)).toEqual(['a3-b4', 'c3-b4', 'c3-d4', 'e3-d4', 'e3-f4', 'g3-f4', 'g3-h4']);
    });

    it('手の列の数が、標準の数と一致する（イングリッシュ・ドラフツの最初の局面の perft）', () => {
        [7, 49, 302, 1469, 7361, 36768].forEach((n, i) => expect(perft(initialBoard(), RED, i + 1)).toBe(n));
    });
});

describe('動き方', () => {
    it('ふつうの駒は、斜め前の空きマスへ1つ。盤の端では片側だけ。白は下へ進む', () => {
        expect(names(legalMoves(boardFrom(['', '', '.r']), RED))).toEqual(['b6-a7', 'b6-c7']);
        expect(names(legalMoves(boardFrom(['', '', '', 'r']), RED))).toEqual(['a5-b6']);
        expect(names(legalMoves(boardFrom(['', 'w']), WHITE))).toEqual(['a7-b6']);
    });

    it('前が塞がれていれば動けない（跳ぶ向こうが盤の外のときも）', () => {
        expect(legalMoves(boardFrom(['.w.w', '..r']), RED)).toEqual([]);
        // 自分の駒の前へは進めない
        expect(names(legalMoves(boardFrom(['', 'r', '.r']), RED))).toEqual(['a7-b8', 'b6-c7']);
    });

    it('キングは前にも後ろにも1つ進める', () => {
        expect(names(legalMoves(boardFrom(['', '', '.R']), RED))).toEqual(['b6-a5', 'b6-a7', 'b6-c5', 'b6-c7']);
    });
});

describe('取る', () => {
    it('斜め隣の相手の駒の向こうが空いていれば跳び越えて取る。取れるときは取る手だけ', () => {
        const board = boardFrom(['', '..w', '.r']);
        const moves = legalMoves(board, RED);
        expect(names(moves)).toEqual(['b6-d8']);
        expect(moves[0].caps).toEqual([sqOf('c7')]);
        const after = applyMove(board, moves[0]);
        expect(after[sqOf('c7')]).toBe(0);
        expect(after[sqOf('d8')]).toBe(RED_KING);
        expect(after[sqOf('b6')]).toBe(0);
    });

    it('ふつうの駒は後ろへ跳べない。キングは後ろへも跳べる', () => {
        expect(legalMoves(boardFrom(['', '', '.r', '..w']), RED).every(m => m.caps.length === 0)).toBe(true);
        const moves = legalMoves(boardFrom(['', '', '.R', '..w']), RED);
        expect(moves).toHaveLength(1);
        expect(moves[0].caps).toEqual([sqOf('c5')]);
    });

    it('向こうが埋まっていると取れない。自分の駒は跳べない', () => {
        expect(legalMoves(boardFrom(['...w', '..w', '.r']), RED).every(m => m.caps.length === 0)).toBe(true);
        expect(legalMoves(boardFrom(['...r', '..r', '.r']), RED).every(m => m.caps.length === 0)).toBe(true);
    });

    it('続けて取れるなら、続けて跳ぶ（途中で止まる手はない）', () => {
        const board = boardFrom(['', '....w', '', '..w', '.r']);
        const moves = legalMoves(board, RED);
        expect(moves).toHaveLength(1);
        expect(names(moves)).toEqual(['b4-d6-f8']);
        expect(moves[0].caps).toEqual([sqOf('c5'), sqOf('e7')]);
        expect(countPieces(applyMove(board, moves[0])).white).toBe(0);
    });

    it('分かれ道があれば、どちらも手になる（取る数が少ない方も選べる）', () => {
        const board = boardFrom(['', '..w', '', '..w.w', '...r']);
        const moves = legalMoves(board, RED);
        expect(moves.map(m => m.caps.length).sort()).toEqual([1, 2]);
    });

    it('取られた駒は、その手が終わるまで盤に残る：同じ駒を2回は取れない。元のマスへは戻れる', () => {
        // 白4つで囲まれた菱形を、キングがぐるりと取って、元の場所（d4）へ戻る
        const moves = legalMoves(boardFrom(['', '..w.w', '', '..w.w', '...R']), RED);
        const full = moves.find(m => m.caps.length === 4);
        expect(full).toBeTruthy();
        expect(full.path[0]).toBe(full.path.at(-1));
        moves.forEach(m => expect(new Set(m.caps).size).toBe(m.caps.length));
    });
});

describe('キングになる', () => {
    it('奥の段に着くとキングになる（赤は上の端、白は下の端）', () => {
        const red = boardFrom(['', '..r']);
        const redMoves = legalMoves(red, RED);
        expect(redMoves.every(m => m.promote)).toBe(true);
        expect(applyMove(red, redMoves[0])[redMoves[0].path.at(-1)]).toBe(RED_KING);
        const white = Array(64).fill(0);
        white[sqOf('b2')] = WHITE_MAN;
        const whiteMoves = legalMoves(white, WHITE);
        expect(whiteMoves.every(m => m.promote)).toBe(true);
        expect(applyMove(white, whiteMoves[0])[whiteMoves[0].path.at(-1)]).toBe(WHITE_KING);
    });

    it('ジャンプの途中で奥の段に着くと、そこで手が終わる（キングとして続けて跳ばない）', () => {
        const moves = legalMoves(boardFrom(['', '..w.w', '.r']), RED);
        expect(names(moves)).toEqual(['b6-d8']);
        expect(moves[0].caps).toHaveLength(1);
        expect(moves[0].promote).toBe(true);
    });

    it('すでにキングなら、奥の段に着いても手は続く', () => {
        const moves = legalMoves(boardFrom(['', '..w.w', '.R']), RED);
        expect(Math.max(...moves.map(m => m.caps.length))).toBe(2);
    });
});

describe('遊び方の図', () => {
    it('図の場面は、ゲームの判定と合っている', () => {
        expect(Object.keys(SCENES)).toEqual(['step', 'jump', 'must', 'multi', 'king', 'kingmove', 'flying']);
        expect(names(sceneMoves('step'))).toEqual(['b6-a7', 'b6-c7']);
        expect(names(sceneMoves('jump'))).toEqual(['b6-d8']);
        // 取れるときは必ず取る：図の ✕（別の駒を進める手）は、実際に指せない
        const must = sceneMoves('must');
        expect(must).toHaveLength(1);
        expect(must[0].caps).toHaveLength(1);
        const multi = sceneMoves('multi');
        expect(multi).toHaveLength(1);
        expect(multi[0].caps).toHaveLength(2);
        expect(multi[0].path.at(-1)).toBe(5);
        expect(sceneMoves('king').every(m => m.promote)).toBe(true);
        expect(names(sceneMoves('flying'))).toEqual(['a5-d8']);
        expect(names(sceneMoves('kingmove'))).toEqual(['b6-a5', 'b6-a7', 'b6-c5', 'b6-c7']);
    });
});
