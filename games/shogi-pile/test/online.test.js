import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { resultSound as resultSoundOf } from '../public/js/game-view.js';

testOnline({ definition, suggest });

describe('決着の音', () => {
    it('席のない観戦の人には、負けの音を鳴らさない', () => {
        expect(resultSoundOf({ you: null, winner: 0 })).toBe('notify');
        expect(resultSoundOf({ you: 1, winner: 0 })).toBe('lose');
        expect(resultSoundOf({ you: 0, winner: 0 })).toBe('win');
        expect(resultSoundOf({ you: null, winner: 0, hotseat: true })).toBe('win');
    });
});
