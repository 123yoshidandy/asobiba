import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { KINGDOM_CARDS, CARD_SETS } from '../public/js/card-data.js';
import { ROLES, MAX_ATTACKS } from '../public/js/kingdom-balance.js';
import { runCpuStep, isCpuToMove } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = ['A', 'B'].map(name => ({ name, isCPU: true }));
const create = (options) => {
    const game = new Game(players, options);
    game.setup();
    return game;
};

describe('王国の偏りを抑える', () => {
    it('基本セットでは、どの役割の札も決まった数だけ入る', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const cards = create({ cardSets: [CARD_SETS.BASE], balanced: true, seed }).selectedKingdomCards.map(id => KINGDOM_CARDS[id.toUpperCase()]);
            expect(cards).toHaveLength(10);
            expect(new Set(cards).size).toBe(10);
            ROLES.forEach(role => expect(cards.filter(role.is).length).toBeGreaterThanOrEqual(role.need));
            expect(cards.filter(c => c.isAttack).length).toBeLessThanOrEqual(MAX_ATTACKS);
        }
    });

    it('CPU 同士が終局まで進み、記録から再現できる', () => {
        const options = { balanced: true, seed: 11, cardSets: [CARD_SETS.BASE] };
        const game = create(options);
        for (let i = 0; i < 5000 && game.phase !== 'end' && isCpuToMove(game); i++) runCpuStep(game, 'normal');
        expect(game.phase).toBe('end');
        expect(Game.replay(players, options, game.commands).selectedKingdomCards).toEqual(game.selectedKingdomCards);
    });

    it('部屋の設定で選べる。設定のない部屋は今までどおり', () => {
        const defaults = definition.settings.defaults();
        const settings = definition.settings.validate({ balanced: true }, defaults);
        expect(definition.create({ players, settings, random: () => 0.5 }).balanced).toBe(true);
        expect(definition.create({ players, settings: defaults, random: () => 0.5 }).balanced).toBe(false);
    });
});
