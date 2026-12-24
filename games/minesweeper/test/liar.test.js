import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, undo, randomCell, totalMines, LEVEL_IDS } from '../public/js/game.js';
import { pickLayout } from '../public/js/solver.js';
import { suggest, hintText } from '../public/js/hint.js';
import adapter from '../public/js/race-adapter.js';

describe('うそつきの数字', () => {
    it.each(LEVEL_IDS)('%s：数字はどれも本当の数の+1か-1で、解ける置き方はヒントだけで最後まで進む', (level) => {
        const start = randomCell(level, 3);
        const picked = pickLayout(11, level, start, { liar: true, limit: 400 });
        expect(picked.solved).toBe(true);
        const game = createGame({ seed: 11, level, start, layout: picked.layout, liar: true });
        expect(game.mineCount).toBe(totalMines(level, false, false, true));
        game.numbers.forEach((n, i) => expect(game.truth[i] === 0 ? n === 1 : Math.abs(n - game.truth[i]) === 1).toBe(true));
        for (let k = 0; k < 600 && game.status === 'playing'; k++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('safe');
            expect(hintText(game, hint)).not.toMatch(/undefined|NaN/);
            expect(applyCommand(game, { type: 'open', i: hint.cell }).ok).toBe(true);
        }
        expect(game.status).toBe('won');
        expect(replay({ seed: 11, level, start, layout: picked.layout, liar: true, commands: game.commands })).toEqual(game);
        expect(undo(game).status).toBe('playing');
    });

    it('まわりの一括開けはできない。部屋は同じシードから同じ盤で、ほかの変え方とは併せられない', () => {
        const settings = { ...adapter.settings.defaults(), liar: 'on' };
        const game = adapter.create({ seed: 9, settings });
        expect(adapter.create({ seed: 9, settings }).numbers).toEqual(game.numbers);
        const open = game.opened.findIndex(v => v);
        expect(applyCommand(game, { type: 'chord', i: open }).ok).toBe(false);
        expect(() => adapter.settings.validate({ ...settings, torus: 'on' })).toThrow();
        expect(adapter.create({ seed: 9, settings: { level: 'beginner' } }).liar).toBeUndefined();
    });
});
