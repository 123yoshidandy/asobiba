import { describe, it, expect } from 'vitest';
import Game, { score, customOf } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/hint.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'A' }];

describe('個数と同じ色の設定', () => {
    it('難しさと同じ値・知らない値は持たない', () => {
        expect(customOf('normal', { length: 4, repeat: true })).toEqual({});
        expect(customOf('normal', { length: 9 })).toEqual({});
        expect(customOf('easy', { length: 5, repeat: true })).toEqual({ length: 5, repeat: true });
    });

    it('同じ色は、答えに残っている数まで数える', () => {
        expect(score([0, 0, 1, 2], [0, 1, 0, 0])).toEqual({ hit: 1, blow: 2 });
    });

    it('変えた設定で当てられて、記録から再現できる', () => {
        for (const length of [3, 5]) {
            const options = { level: 'easy', seed: 9, length, repeat: true };
            const game = new Game(players, options);
            expect(game.config).toMatchObject({ length, repeat: true, colors: 5 });
            for (let i = 0; i < 10 && !game.isOver; i++) game.applyCommand(0, suggest(game, 0));
            expect(game.isOver).toBe(true);
            expect(Game.replay(players, options, game.commands).result).toEqual(game.result);
            expect(createGameView(game, 0).config.length).toBe(length);
        }
    });

    it('部屋の設定と保存', () => {
        const settings = definition.settings.validate({ length: 3, repeat: 'off' }, definition.settings.defaults());
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], random: () => 0.5, settings });
        expect(game.config).toMatchObject({ length: 3, repeat: false });
        expect(definition.restore(definition.persist(game)).config).toEqual(game.config);
        const plain = definition.create({ players: [{ name: 'A' }, { name: 'B' }], random: () => 0.5, settings: { level: 'normal' } });
        expect(definition.persist(plain)).not.toHaveProperty('length');
    });
});
