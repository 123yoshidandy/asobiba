import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, suggest } from '../public/js/game.js';

describe('ヒント', () => {
    it('おすすめを出し続けると、全部見つかる。出すだけでは状態を変えない', () => {
        const game = createGame({ seed: 5, size: 'small' });
        while (!game.done) {
            const before = JSON.stringify(game);
            const command = suggest(game);
            expect(JSON.stringify(game)).toBe(before);
            expect(applyCommand(game, command).ok).toBe(true);
        }
        expect(suggest(game)).toBe(null);
    });
});
