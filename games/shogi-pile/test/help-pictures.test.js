import { describe, it, expect } from 'vitest';
import { KINDS } from '../public/js/game.js';
import { GROUPS, EXAMPLES, pull } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('点の見本に、すべての駒がある', () => {
        expect(GROUPS.flatMap(g => g.kinds).sort()).toEqual(Object.keys(KINDS).sort());
    });

    it('引き方の例は、取れる形と崩れる形', () => {
        expect(pull(EXAMPLES.good).status).toBe('taken');
        expect(pull(EXAMPLES.bad).status).toBe('fail');
    });
});
