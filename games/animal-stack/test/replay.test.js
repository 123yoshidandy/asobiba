import { describe, expect, it } from 'vitest';
import { chooseMove } from '../public/js/cpu-player.js';
import { applyCommand, createGame, persist, replay, settle } from '../public/js/game.js';
import { validSave } from '../public/js/storage.js';

const positions = (game) => game.bodies.map(b => [b.x, b.y, b.c, b.s]);

describe('記録からの再現', () => {
    it('同じシードと同じ操作なら、同じ位置と向きになる', () => {
        const game = createGame({ mode: 'two', seed: 11 });
        while (!game.over && game.log.length < 6) {
            applyCommand(game, chooseMove(game, 'normal'));
            settle(game);
        }
        const saved = JSON.parse(JSON.stringify(persist(game)));
        expect(validSave(saved)).toBe(true);
        const again = replay(saved);
        expect(positions(again)).toEqual(positions(game));
        expect([again.turn, again.over, again.height]).toEqual([game.turn, game.over, game.height]);
    });

    it('当てられない操作のある記録は、投げる', () => {
        expect(() => replay({ mode: 'solo', level: 'normal', seed: 1, log: [{ type: 'drop', x: 999, r: 0 }] })).toThrow();
    });
});
