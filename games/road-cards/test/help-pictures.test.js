import { describe, it, expect } from 'vitest';
import { canUse, canAttack } from '../public/js/game.js';
import { HAZARDS, fixFor, CAR, TRY, GOAL } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('じゃまする札は5種類で、直す札で直せる', () => {
        expect(HAZARDS).toHaveLength(5);
        for (const hazard of HAZARDS) {
            const car = { ...CAR, battle: hazard === 'hLimit' ? null : hazard, limited: hazard === 'hLimit', green: hazard !== 'hStop' };
            expect(canUse(fixFor(hazard), car, GOAL)).toBe(true);
        }
        expect(canAttack('hStop', CAR)).toBe(true);
    });

    it('例は、ちょうど着く札だけが出せる', () => {
        expect(TRY.map(id => canUse(id, CAR, GOAL))).toEqual([true, false]);
    });
});
