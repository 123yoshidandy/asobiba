import { describe, it, expect } from 'vitest';
import { legalMoves, applyMove, blockedReason, DONE } from '../public/js/rules.js';

const state = (a, b) => ({ pieces: [a, b] });

describe('ロイヤル・ゲーム・オブ・ウルのルール', () => {
    it('0 の目では動けない。出していない駒は1つにまとめる', () => {
        expect(legalMoves(state([0, 0], [0, 0]), 0, 0)).toEqual([]);
        expect(legalMoves(state([0, 0], [0, 0]), 0, 2)).toEqual([{ piece: 0, from: 0, to: 2, capture: false }]);
    });

    it('自分の駒には重ならず、上がりはぴったり', () => {
        expect(blockedReason(state([3, 5], [0, 0]), 0, 3, 2)).toBeTruthy();
        expect(blockedReason(state([13, 0], [0, 0]), 0, 13, 3)).toBeTruthy();
        expect(blockedReason(state([13, 0], [0, 0]), 0, 13, 2)).toBe(null);
    });

    it('中の列の駒は取れる。中の花の上の駒は取れない', () => {
        const s = state([6, 0], [7, 0]);
        expect(applyMove(s, 0, 0, 7)).toBe(0);
        expect(s.pieces[1][0]).toBe(0);
        expect(blockedReason(state([5, 0], [8, 0]), 0, 5, 3)).toBeTruthy();
    });

    it('自分だけの列では、相手と同じ番号でも取らない', () => {
        const s = state([0, 0], [3, 0]);
        expect(applyMove(s, 0, 0, 3)).toBe(null);
        expect(s.pieces[1][0]).toBe(3);
        expect(DONE).toBe(15);
    });
});
