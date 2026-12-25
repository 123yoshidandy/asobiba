import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { make } from './helpers.js';

describe('ヒント（suggest）', () => {
    it('自分の番に、指せる手をすすめる。状態は変えない', () => {
        const game = make();
        const before = JSON.stringify(game.persist());
        const command = suggest(game, 0);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(suggest(game, 1)).toBe(null);
        expect(game.applyCommand(0, command)).toBe(true);
    });
});
