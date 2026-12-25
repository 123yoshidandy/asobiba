import { describe, it, expect } from 'vitest';
import { judgeAt, turningInfo, unsupported } from '../public/js/turning-judge.js';
import { sqName } from '../public/js/rules.js';
const at = (r, c) => r * 15 + c;
const boardOf = (black, white) => {
    const board = new Array(225).fill(0);
    black.forEach(sq => { board[sq] = 1; });
    white.forEach(sq => { board[sq] = 2; });
    return board;
};
const info = (board, color, sq) => ({ board, size: 15, color, sq, field: 'plain', renju: false });

describe('分かれ目', () => {
    // 黒の四（左は白で止まっている）
    const board = boardOf([at(7, 3), at(7, 4), at(7, 5), at(7, 6)], [at(7, 2), at(0, 0), at(0, 2), at(0, 4)]);

    it('五を逃した手と、止め忘れた手に印を付ける。勝つ手には付けない', () => {
        expect(judgeAt(info(board, 1, at(12, 12)))).toMatchObject({ to: at(7, 7), best: sqName(at(7, 7), 15), score: 0 });
        expect(judgeAt(info(board, 1, at(7, 7)))).toBeNull();
        expect(judgeAt(info(board, 2, at(12, 12)))).toMatchObject({ to: at(7, 7), bestScore: 0 });
        expect(judgeAt(info(board, 2, at(7, 7)))).toBeNull();
    });

    it('局面の情報を作る。合わない遊び方は調べない', () => {
        const next = [...board];
        next[at(7, 7)] = 1;
        expect(turningInfo({ board, size: 15, variant: 'standard', field: 'plain' }, { board: next, lastMove: { sq: at(7, 7) } })).toMatchObject({ color: 1, sq: at(7, 7) });
        expect(unsupported({ variant: 'standard', field: 'plain' })).toBeNull();
        expect(unsupported({ variant: 'misere', field: 'plain' })).toBeTruthy();
        expect(unsupported({ variant: 'standard', field: 'gravity' })).toBeTruthy();
    });
});
