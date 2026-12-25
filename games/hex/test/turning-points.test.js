import { describe, it, expect } from 'vitest';
import { judgeAt, turningInfo, unsupported } from '../public/js/turning-judge.js';

const at = (r, c) => r * 11 + c;

describe('分かれ目', () => {
    // 赤が上から縦に10個。下の辺まであと1マス
    const board = new Array(121).fill(0);
    for (let r = 0; r < 10; r++) board[at(r, 2)] = 1;
    for (let r = 0; r < 9; r++) board[at(r, 8)] = 2;
    board[at(10, 1)] = 2;    // つなぐ点は1つだけ

    it('つなぐ手を逃した手と、止め忘れた手に印を付ける', () => {
        expect(judgeAt({ board, color: 1, sq: at(5, 5) })).toMatchObject({ score: 0 });
        expect(judgeAt({ board, color: 1, sq: at(10, 2) })).toBeNull();
        expect(board).toHaveLength(121);
        const open = [...board];
        for (let r = 0; r < 11; r++) open[at(r, 8)] = 0;
        expect(judgeAt({ board: open, color: 2, sq: at(5, 5) })).toMatchObject({ to: at(10, 2), bestScore: 0 });
    });

    it('目隠しは調べない', () => {
        expect(unsupported({ blind: true })).toBeTruthy();
        expect(unsupported({ blind: false })).toBeNull();
        expect(turningInfo({ board, ply: 3 }, { board, ply: 5, lastMove: { sq: 0 } })).toBeNull();
    });
});
