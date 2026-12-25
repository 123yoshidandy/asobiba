import { describe, it, expect } from 'vitest';
import Game, { CARDS, COLORS, ALL_COLORS, colorsOf } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { players, makeGame, snapshot } from './helpers.js';

const all = (game) => [...game.deck, ...colorsOf(game).flatMap(c => game.discards[c]), ...game.players.flatMap(p => [...p.hand, ...colorsOf(game).flatMap(c => p.expeditions[c])])];

describe('6色目の探検', () => {
    it('紫の12枚を足した72枚で遊ぶ。5色の配り方は変わらない', () => {
        const six = makeGame(3, { sixth: true });
        expect(CARDS).toHaveLength(72);
        expect(new Set(all(six)).size).toBe(72);
        expect(Object.keys(six.discards)).toEqual(ALL_COLORS);
        const five = makeGame(3);
        expect(new Set(all(five)).size).toBe(60);
        expect(Object.keys(five.discards)).toEqual(COLORS);
        expect(five.options).toEqual({ seed: 3, rounds: 3 });
        expect(createGameView(five, 0).sixth).toBeUndefined();
    });

    it('CPU どうしが、どの強さでも最後まで進み、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(true), { seed: 7, sixth: true });
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) runCpuStep(game, game.current, PROFILES[level]);
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('部屋の設定で6色にできる。設定のない部屋は5色。相手の手札と山札は届かない', () => {
        const settings = definition.settings.validate({ sixth: 1 }, definition.settings.defaults());
        expect(settings).toEqual({ sixth: 1, level: 'normal' });
        expect(definition.settings.validate({}, { level: 'strong' })).toEqual({ sixth: 0, level: 'strong' });
        const roomPlayers = [{ name: 'A' }, { name: 'B' }];
        const game = definition.create({ players: roomPlayers, random: createRandom(5), settings });
        const view = definition.view(game, 0, {});
        expect(view.sixth).toBe(true);
        expect(view.players[1].hand).toBe(null);
        expect(view.deckCount).toBe(56);
        expect(definition.create({ players: roomPlayers, random: createRandom(5) }).options.sixth).toBeUndefined();
    });
});
