import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { BANNED_PAIRS, drawOffer } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('神のドラフト', () => {
    it('3枚は重ならず、偏る組を含まない', () => {
        for (let seed = 1; seed <= 200; seed++) {
            const offer = drawOffer(createRandom(seed));
            expect(new Set(offer).size).toBe(3);
            BANNED_PAIRS.forEach(pair => expect(pair.every(g => offer.includes(g))).toBe(false));
        }
    });

    it('後の手番の人が先に選び、残りから先の人が選んで、置くところから始まる', () => {
        const game = new Game(players, { seed: 4, draft: true });
        expect(game.state.phase).toBe('draft');
        expect(game.current).toBe(1 - game.first);
        const offer = createGameView(game, game.current).offer;
        expect(game.applyCommand(game.current, { type: 'god', god: offer[0] })).toBe(true);
        expect(game.applyCommand(game.current, { type: 'god', god: offer[0] })).toBe(false);
        expect(game.applyCommand(game.current, { type: 'god', god: offer[1] })).toBe(true);
        expect(game.state.phase).toBe('place');
        expect(game.current).toBe(game.first);
    });

    it('自動対局が最後まで進み、記録から再現できる', () => {
        const game = new Game(players, { seed: 7, draft: true });
        let steps = 0;
        while (!game.isOver() && steps++ < 300) runCpuStep(game, game.current, PROFILES.normal);
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
    });

    it('部屋の設定：ドラフトを選べる。前からの true・false はそのまま', () => {
        const current = definition.settings.defaults();
        expect(definition.settings.validate({ gods: 'draft' }, current).gods).toBe('draft');
        expect(definition.settings.validate({ gods: true }, current).gods).toBe(true);
        expect(new Game(players, { seed: 1 }).options).toEqual({ seed: 1, gods: null });
    });
});
