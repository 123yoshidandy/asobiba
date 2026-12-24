import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import { createDuel, applyDuel, replayDuel, chooseDuel, actorOf, placerOf, DUEL_LEVELS } from '../public/js/duel.js';

describe('置く側と動かす側の対戦', () => {
    it('置く側が2枚置いてから動かす。番でない操作と、埋まったマスは断る', () => {
        const game = createDuel({ seed: 2 });
        expect(applyDuel(game, { type: 'move', dir: 'left' }).ok).toBe(false);
        expect(applyDuel(game, { type: 'place', i: 0, value: 2 }).ok).toBe(true);
        expect(applyDuel(game, { type: 'place', i: 0, value: 2 }).ok).toBe(false);
        expect(applyDuel(game, { type: 'place', i: 1, value: 8 }).ok).toBe(false);
        expect(applyDuel(game, { type: 'place', i: 1, value: 2 }).ok).toBe(true);
        expect(actorOf(game)).toBe(1 - placerOf(game));
        expect(applyDuel(game, { type: 'move', dir: 'left' }).ok).toBe(true);
        expect(game.scores[1 - placerOf(game)]).toBe(4);
    });

    it.each(DUEL_LEVELS)('%s どうしの対局は、役を入れ替えて終わり、記録から同じ局面になる', (level) => {
        const game = createDuel({ seed: 5 });
        for (let n = 0; n < 2000 && !game.over; n++) expect(applyDuel(game, chooseDuel(game, level)).ok).toBe(true);
        expect(game.over).toBe(true);
        expect(game.round).toBe(1);
        expect(replayDuel(game)).toEqual(game);
    });

    it('部屋の設定と定義：対戦は2人・4×4の2048だけで、今までの早解きは変わらない', () => {
        const defaults = definition.settings.defaults();
        const duel = definition.settings.validate({ play: 'duel' }, { ...defaults, variant: 'hex' });
        expect(duel).toMatchObject({ play: 'duel', variant: 'classic' });
        expect(() => definition.settings.validate({ variant: 'hex' }, duel)).toThrow(GameError);
        const players = [{ name: 'あ', isCPU: false }, { name: 'い', isCPU: false }];
        const random = () => 0.5;
        expect(() => definition.create({ players: [...players, players[0]], settings: duel, random, now: 0 })).toThrow(GameError);
        const game = definition.create({ players, settings: duel, random, now: 0 });
        expect(definition.view(game, 1)).toMatchObject({ mode: 'duel', seat: 1, names: ['あ', 'い'] });
        expect(definition.create({ players, settings: defaults, random, now: 0 }).mode).toBeUndefined();
    });
});
