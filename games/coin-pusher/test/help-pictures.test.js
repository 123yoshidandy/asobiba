import { describe, it, expect } from 'vitest';
import { KINDS } from '../public/js/game.js';
import { rows } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('実の種類と点が、決まりと合う', () => {
        expect(rows().map(r => r.kind)).toEqual(Object.keys(KINDS));
        for (const { kind, text } of rows()) expect(text).toContain(`${KINDS[kind].points}点`);
    });
});
