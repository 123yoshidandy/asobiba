import { describe, it, expect } from 'vitest';
import { resultScore, passText } from '../public/js/board-view.js';
import { createState } from '../public/js/rules.js';

describe('結果の内訳と番飛ばし', () => {
    it('数えて決まったときは、残った駒の数を出す', () => {
        const state = createState('small', 7);
        const score = resultScore({ reason: 'score', state });
        expect(score[0] + score[1]).toBe(state.top.filter(v => v === 1 || v === 2).length);
        expect(resultScore({ reason: 'timeout', state })).toBeNull();
    });

    it('同じ人が続けて指す番になったら、飛ばした人を知らせる', () => {
        const view = { over: false, current: 0, you: 0, firstSeat: 0, lastMove: { seat: 0 } };
        expect(passText(view, false)).toContain('相手は');
        expect(passText({ ...view, you: 1 }, false)).toContain('あなたは');
        expect(passText(view, true)).toContain('黒は');
        expect(passText({ ...view, lastMove: { seat: 1 } }, false)).toBe('');
    });
});
