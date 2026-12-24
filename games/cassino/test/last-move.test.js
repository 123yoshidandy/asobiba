// 直前の手の文
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import { moveText, lastMoveOf } from '../public/js/ui.js';

const play = (seat, action, extra = {}) => ({ type: 'play', seat, card: '7S', action, take: [], cards: [], ...extra });

describe('直前の手', () => {
    it('置く・取る・組むを文にする', () => {
        expect(moveText(play(1, 'trail'))).toBe('♠7を置いた');
        expect(moveText(play(1, 'capture', { cards: ['3H', '4D'] }))).toBe('♠7で ♥3・♦4 を取った');
        expect(moveText(play(1, 'build', { card: '3S', build: { value: 8 } }))).toBe('♠3で 8の組を作った');
        expect(moveText(play(1, 'capture', { cards: ['AH', 'AC', 'AD', '2H', '2S'] }))).toBe('♠7で ♠2・♥A・♣A・♦A ほか1枚 を取った');
    });

    it('ほかの人のいちばん新しい手を残し、自分が出したあとと、ラウンドの始めは出さない', () => {
        const other = play(1, 'trail');
        expect(lastMoveOf([other, { type: 'deal', dealNo: 2 }], 0)).toBe(other);
        expect(lastMoveOf([other, play(0, 'trail')], 0)).toBeNull();
        expect(lastMoveOf([other, { type: 'deal', dealNo: 1 }], 0)).toBeNull();
    });
});
