import { describe, it, expect } from 'vitest';
import { MECH_ABILITIES } from '../public/js/data.js';

describe('友愛の説明', () => {
    it('戦闘のあとも、労働者だけの領地に入ったときも下がらないとわかる', () => {
        expect(MECH_ABILITIES.camaraderie.text).toContain('戦闘のあとも、労働者だけの領地に入ったときも');
    });
});
