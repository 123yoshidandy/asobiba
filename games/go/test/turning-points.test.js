import { describe, it, expect } from 'vitest';
import { judgeAt, turningInfo, unsupported } from '../public/js/turning-judge.js';

describe('分かれ目', () => {
    const board = new Array(81).fill(0);
    // 黒の5子が、あと1手で取れる
    [20, 21, 22, 23, 24].forEach(sq => { board[sq] = 1; });
    [11, 12, 13, 14, 15, 19, 25, 29, 30, 31, 32].forEach(sq => { board[sq] = 2; });

    it('同じ局面なら同じ結果になる', () => {
        const info = { board, size: 9, color: 1, sq: 80, komi: 6.5, torus: false, placed: [0, 5, 11], prisoners: { 1: 0, 2: 0 }, moveNumber: 16, retake: -1 };
        expect(judgeAt(info)).toEqual(judgeAt(info));
    });

    it('9路のふつうの碁だけ調べる。序盤とパスは調べない', () => {
        expect(unsupported({ size: 9, options: {} })).toBeNull();
        expect(unsupported({ size: 19, options: {} })).toBeTruthy();
        expect(unsupported({ size: 9, options: { phantom: true } })).toBeTruthy();
        const next = { board, moveNumber: 3, lastMove: { sq: 20 } };
        expect(turningInfo({ board, moveNumber: 2 }, next)).toBeNull();
        expect(turningInfo({ board, moveNumber: 16 }, { board, moveNumber: 17, lastMove: { sq: -1 } })).toBeNull();
    });
});
