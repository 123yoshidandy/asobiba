import { describe, it, expect } from 'vitest';
import { lastPick, favorNote } from '../public/js/game-view.js';

describe('相手が取ったものの要約', () => {
    const pick = { seq: 2, type: 'pick', seat: 1, from: 0, mine: [3], theirs: [1, 2] };

    it('自分の贈り物から相手が取ったものと、来たものを返す', () => {
        expect(lastPick({ you: 0, events: [pick, { seq: 3, type: 'secret', seat: 1, card: null }] })).toEqual({ picker: 1, taken: [3], received: [1, 2] });
    });

    it('自分が次に行動したら消える。相手の伏せた札は含まない', () => {
        expect(lastPick({ you: 0, events: [pick, { seq: 3, type: 'secret', seat: 0, card: 1 }] })).toBe(null);
        expect(lastPick({ you: 1, events: [pick] })).toBe(null);
    });

    it('印の動きを返す', () => {
        const result = { favorBefore: [0, null], favor: [0, 1], counts: [[1, 0], [1, 2]] };
        expect(favorNote(result, 0)).toBe('kept');
        expect(favorNote(result, 1)).toBe('moved');
    });
});
