import { describe, expect, it } from 'vitest';
import { applyCommand, createGame, persist, replay } from '../public/js/game.js';
import { validSave } from '../public/js/storage.js';

const play = (game, shots) => {
    for (let i = 0; i < shots && !game.over; i++) {
        if (i % 4 === 3) applyCommand(game, { type: 'swap' });
        applyCommand(game, { type: 'shoot', a: ((i * 2311) % 19001) - 9500 });
    }
    return game;
};

describe('記録からの再現', () => {
    it.each([{ mode: 'level', level: 12 }, { mode: 'endless', seed: 99 }])('%o は、保存から同じ局面になる', (options) => {
        const game = play(createGame(options), 25);
        const saved = JSON.parse(JSON.stringify(persist(game)));
        expect(validSave(saved)).toBe(true);
        expect(replay(saved)).toEqual(game);
    });

    it('当てられない操作のある記録は、投げる', () => {
        expect(() => replay({ mode: 'level', level: 1, seed: 1, log: [{ type: 'shoot', a: 100000 }] })).toThrow();
    });
});
