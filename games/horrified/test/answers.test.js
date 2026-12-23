import { describe, it, expect } from 'vitest';
import { createAnswerMemo } from '../public/js/answers.js';

describe('怪物の番の答えの控え', () => {
    it('送れた答えは、もう一度出さない', () => {
        const memo = createAnswerMemo();
        expect(memo.send('3:defend', () => true)).toBe(true);
        expect(memo.has('3:defend')).toBe(true);
        expect(memo.has('4:target')).toBe(false);
    });

    it('送れなかった答えは控えに残さない', () => {
        const memo = createAnswerMemo();
        expect(memo.send('3:defend', () => false)).toBe(false);
        expect(memo.has('3:defend')).toBe(false);
    });

    it('送っている間の描き直しでは出し直さない', () => {
        const memo = createAnswerMemo();
        memo.send('3:defend', () => memo.has('3:defend'));
        expect(memo.has('3:defend')).toBe(true);
        memo.forget();
        expect(memo.has('3:defend')).toBe(false);
    });
});
