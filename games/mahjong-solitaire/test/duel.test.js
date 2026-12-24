import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import { createDuel, applyTake, replayDuel, chooseTake, turnOf, visibleTiles, HIDDEN, DUEL_LEVELS } from '../public/js/duel.js';
import { legalPairs } from '../public/js/game.js';

describe('交互に取る対戦', () => {
    it('組を取るたびに点が入り、取れない組は断る', () => {
        const game = createDuel({ seed: 3, layout: 'small' });
        const seat = turnOf(game);
        const [{ a, b }] = legalPairs(game);
        expect(applyTake(game, { type: 'remove', a, b }).ok).toBe(true);
        expect(game.scores[seat]).toBe(1);
        expect(applyTake(game, { type: 'remove', a, b }).ok).toBe(false);
        expect(applyTake(game, { type: 'shuffle' }).ok).toBe(false);
    });

    it.each(DUEL_LEVELS)('%s どうしの対局は、取れる組がなくなって勝者が決まり、記録から同じ局面になる', (level) => {
        const game = createDuel({ seed: 5, layout: 'small' });
        for (let n = 0; n < 100 && !game.over; n++) expect(applyTake(game, chooseTake(game, level)).ok).toBe(true);
        expect(game.over).toBe(true);
        expect([0, 1]).toContain(game.winner);
        expect(replayDuel(game)).toEqual(game);
    });

    it('CPU は、隠れた牌の絵柄が違っても同じ手を選ぶ', () => {
        const game = createDuel({ seed: 9, layout: 'small' });
        const masked = { ...game, tiles: visibleTiles(game).map((kind, i) => (kind === HIDDEN ? game.tiles[(i + 1) % game.tiles.length] : kind)) };
        for (const level of DUEL_LEVELS) expect(chooseTake(masked, level)).toEqual(chooseTake(game, level));
    });

    it('部屋：対戦は2人で、ビューにシードと隠れた牌を入れない。今までの早解きは変わらない', () => {
        const defaults = definition.settings.defaults();
        const duel = definition.settings.validate({ play: 'duel', layout: 'small' }, defaults);
        const players = [{ name: 'あ', isCPU: false }, { name: 'い', isCPU: false }];
        const random = () => 0.3;
        expect(() => definition.create({ players: [...players, players[0]], settings: duel, random, now: 1 })).toThrow(GameError);
        const game = definition.create({ players, settings: duel, random, now: 1 });
        const view = definition.view(game, 1);
        expect(view.seed).toBeUndefined();
        expect(view.tiles).toEqual(visibleTiles(game));
        expect(view.tiles).toContain(HIDDEN);
        expect(definition.create({ players, settings: defaults, random, now: 1 }).mode).toBeUndefined();
    });
});
