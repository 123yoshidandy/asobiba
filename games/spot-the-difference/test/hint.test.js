import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, suggest, W, H } from '../public/js/game.js';

describe('ヒント', () => {
    it('まだ見つけていない違いを示し、見つけるまで同じ所を示す', () => {
        const game = createGame(3, 'normal');
        const index = suggest(game);
        expect(applyCommand(game, { type: 'hint' })).toEqual({ type: 'hint', index });
        expect(applyCommand(game, { type: 'hint' })).toEqual({ type: 'hint', index });
        expect(game.hinted).toEqual([index]);
        const box = game.scene.diffs[index].regions[0];
        applyCommand(game, { type: 'tap', x: Math.max(0, Math.min(W, box.x + box.w / 2)), y: Math.max(0, Math.min(H, box.y + box.h / 2)) });
        expect(game.found).toContain(index);
        expect(suggest(game)).not.toBe(index);
    });
});
