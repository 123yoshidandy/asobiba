import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';

describe('ヒント', () => {
    it('ヒントの向きに進み続けると、どの面も抜けられる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game({ level, stage: 3 });
            let steps = 0;
            while (!game.solved && steps++ < 100) game.applyCommand({ type: 'move', dir: game.solution()[0] });
            expect(game.solved).toBe(true);
        }
    });
});
