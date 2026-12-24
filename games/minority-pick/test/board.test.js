import { test, expect } from 'vitest';
import { needsCover, shownPick } from '../public/js/board.js';

test('1台を回すとき、人が選び終えて CPU を待つ間は、覆いを出さず、答えも出さない', () => {
    const view = { hotseat: true, phase: 'choose', round: 1, you: 0, actors: [2], myPick: 'a' };
    expect(needsCover(view, '1:1')).toBe(false);
    expect(shownPick(view, {})).toBe(null);
});

test('1台を回すとき、手番の人には覆いを出し、ひとりで遊ぶときは自分の答えを出したままにする', () => {
    const view = { hotseat: true, phase: 'choose', round: 1, you: 1, actors: [1, 2], myPick: null };
    expect(needsCover(view, '1:0')).toBe(true);
    expect(shownPick(view, { side: 'b' })).toBe('b');
    expect(shownPick({ hotseat: false, you: 0, actors: [2], myPick: 'a' }, {})).toBe('a');
});
