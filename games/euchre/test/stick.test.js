import { describe, it, expect } from 'vitest';
import Game, { suitOf } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const players = [0, 1, 2, 3].map(i => ({ name: `P${i}`, isCPU: true }));

describe('スティック・ザ・ディーラー', () => {
    it('2周目の親はパスできない', () => {
        const game = new Game(players, { seed: 1, stick: true });
        for (let i = 0; i < 7; i++) expect(game.applyCommand(game.turn, { type: 'pass' })).toBe(true);
        expect(game.turn).toBe(game.dealer);
        expect(game.applyCommand(game.dealer, { type: 'pass' })).toBe(false);
        const suit = ['S', 'H', 'D', 'C'].find(s => s !== suitOf(game.upcard));
        expect(game.applyCommand(game.dealer, { type: 'call', suit })).toBe(true);
        expect(createGameView(game, 0).stick).toBe(true);
    });

    it('設定がなければ、今までどおり配り直す', () => {
        const game = new Game(players, { seed: 1 });
        for (let i = 0; i < 8; i++) expect(game.applyCommand(game.turn, { type: 'pass' })).toBe(true);
        expect(game.phase).toBe('bid1');
        expect(createGameView(game, 0).stick).toBeUndefined();
    });

    it('CPU どうしで終局まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const game = new Game(players, { seed: 7, target: 5, stick: true });
            let steps = 0;
            while (!game.isOver() && steps++ < 3000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(Game.replay(game.persist().players, game.options, game.commands).scores).toEqual(game.scores);
        }
    });
});
