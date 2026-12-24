import { describe, it, expect } from 'vitest';
import * as rules from '../public/js/game.js';

describe('ヒント', () => {
    it.each(rules.LEVELS)('%s：ヒントのとおりに抜くと、クリアする', (level) => {
        const state = rules.createGame({ level, stage: 0 });
        while (state.phase === 'play') rules.applyCommand(state, { type: 'pull', pin: rules.suggest(state) });
        expect(state.failed).toBe(null);
    });
});
