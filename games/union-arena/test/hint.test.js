import { describe, it, expect } from 'vitest';
import Match from '../public/js/match.js';
import { suggest } from '../public/js/cpu-player.js';
import { DATA } from './fixtures.js';

const newMatch = (seed) => new Match([{ name: 'a' }, { name: 'b' }], { seed, deckIds: ['test-a', 'test-b'], first: 0 }, DATA);

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('両者がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const match = newMatch(seed);
        for (let i = 0; i < 3000 && !match.isOver(); i++) {
            const seat = match.actor();
            const before = JSON.stringify(match.persist());
            const action = suggest(match, seat);
            expect(JSON.stringify(match.persist())).toBe(before);
            expect(match.applyCommand(seat, action), match.lastError).toBe(true);
        }
        expect(match.isOver()).toBe(true);
    }, 60000);

    it('番でない人には出さない', () => {
        const match = newMatch(3);
        expect(suggest(match, 1 - match.actor())).toBeNull();
    });
});
