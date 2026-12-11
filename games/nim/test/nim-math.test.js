import { describe, it, expect } from 'vitest';
import { nimValue, nimSum, legalMoves, applyMove, isWinning, solveExact, winningMoves, stallingMove, maxTake } from '../public/js/nim-math.js';

describe('ニム和', () => {
    it('山ごとの値の XOR。3・4・5 は 2、1・3・5・7 は 0', () => {
        expect(nimSum([3, 4, 5])).toBe(2);
        expect(nimSum([1, 3, 5, 7])).toBe(0);
        expect(nimSum([0, 0, 0])).toBe(0);
    });

    it('上限 L があるときの山の値は、石の数を L+1 で割った余り', () => {
        expect(nimValue(7, 3)).toBe(3);
        expect(nimValue(4, 3)).toBe(0);
        expect(nimValue(5, 0)).toBe(5);
        expect(nimSum([5, 6, 7], 3)).toBe(1 ^ 2 ^ 3);
    });
});

describe('合法手', () => {
    it('山ごとに 1〜石の数（上限があれば上限まで）。石がない山は打てない', () => {
        expect(legalMoves([2, 0, 1])).toEqual([{ pile: 0, count: 1 }, { pile: 0, count: 2 }, { pile: 2, count: 1 }]);
        expect(legalMoves([5, 1], 2)).toEqual([{ pile: 0, count: 1 }, { pile: 0, count: 2 }, { pile: 1, count: 1 }]);
        expect(maxTake(5, 3)).toBe(3);
        expect(maxTake(2, 3)).toBe(2);
        expect(applyMove([3, 4], { pile: 1, count: 4 })).toEqual([3, 0]);
    });
});

describe('勝てる局面と勝てる手', () => {
    it('ふつうのニム：ニム和が 0 でないなら勝ち。すべての局面を数えた結果と一致する（山3つ・各6個まで、上限なし・2・3）', () => {
        for (const limit of [0, 2, 3]) {
            for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) for (let c = b; c <= 6; c++) {
                expect(isWinning([a, b, c], { limit }), `${a},${b},${c} 上限${limit}`).toBe(solveExact([a, b, c], { limit }));
            }
        }
    });

    it('勝てる手を打つと、相手はニム和 0（負け）の局面になる。3・4・5 の勝ちの手は「山1から2個」の1通り', () => {
        const moves = winningMoves([3, 4, 5], {});
        expect(moves).toEqual([{ pile: 0, count: 2 }]);
        expect(nimSum(applyMove([3, 4, 5], moves[0]))).toBe(0);
        expect(winningMoves([1, 3, 5, 7], {})).toEqual([]); // 後手が勝つ並び
    });

    it('ミゼア：1個の山が奇数なら、手番の人が負け・偶数なら勝ち（すべての山が1個以下のとき）', () => {
        expect(isWinning([1], { misere: true })).toBe(false);
        expect(isWinning([1, 1], { misere: true })).toBe(true);
        expect(isWinning([1, 1, 1], { misere: true })).toBe(false);
        expect(isWinning([], { misere: true })).toBe(true);
        expect(isWinning([], {})).toBe(false);
    });

    it('ミゼア：大きい山が1つだけなら、それを1個に（または0個に）して、1個の山の数を奇数にする', () => {
        // 1・1・3：3 から2個取って 1・1・1（相手が負け）。3個全部取ると 1・1（相手が勝ち）
        expect(winningMoves([1, 1, 3], { misere: true })).toEqual([{ pile: 2, count: 2 }]);
        // 1・3：3 を全部取って 1 を残す
        expect(winningMoves([1, 3], { misere: true })).toEqual([{ pile: 1, count: 3 }]);
    });

    it('ミゼア：2個以上の山が2つ以上あるあいだは、ふつうのニムと同じ勝ち負け', () => {
        for (let a = 2; a <= 6; a++) for (let b = a; b <= 6; b++) {
            expect(isWinning([a, b, 1], { misere: true }), `${a},${b},1`).toBe(nimSum([a, b, 1]) !== 0);
        }
    });

    it('上限つきのミゼアも解ける。勝てる手は必ず合法で、打つと相手が負けの局面になる', () => {
        const rules = { misere: true, limit: 3 };
        for (const piles of [[3, 4, 5], [5, 6, 7], [2, 2, 9], [1, 3, 5, 7]]) {
            for (const move of winningMoves(piles, rules)) {
                expect(legalMoves(piles, 3)).toContainEqual(move);
                expect(isWinning(applyMove(piles, move), rules)).toBe(false);
            }
        }
    });

    it('負け局面で打つ手は、いちばん大きい山から1個', () => {
        expect(stallingMove([1, 3, 5, 7])).toEqual({ pile: 3, count: 1 });
    });
});
