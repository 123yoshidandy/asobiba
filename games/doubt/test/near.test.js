import { describe, it, expect } from 'vitest';
import Game, { rankChoices } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players } from './helpers.js';

const make = (seed = 1) => new Game(players(4).map(p => ({ ...p, isCPU: true })), { seed, near: true });

describe('宣言は前後も可', () => {
    it('最初は A だけ。次からは、前の宣言の前・同じ・次', () => {
        const game = make();
        expect(rankChoices(game.publicState())).toEqual([0]);
        expect(game.applyCommand(game.turn, { type: 'play', indices: [0], rank: 1 })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'play', indices: [0], rank: 0 })).toBe(true);
        for (const seat of game.undecided()) game.applyCommand(seat, { type: 'pass' });
        expect(rankChoices(game.publicState())).toEqual([12, 0, 1]);
        expect(game.applyCommand(game.turn, { type: 'play', indices: [0] })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'play', indices: [0], rank: 12 })).toBe(true);
        expect(game.pending.rank).toBe(12);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).rank).toBe(12);
    });

    it('CPU だけで最後まで進み、記録から再現できる', () => {
        const game = make(5);
        const levels = ['easy', 'normal', 'strong'];
        for (let i = 0; i < 6000 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            expect(runCpuStep(game, seat, PROFILES[levels[seat % 3]])).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
    });

    it('部屋で選べる', () => {
        const defaults = definition.settings.defaults();
        expect(definition.settings.validate({ near: 'on' }, defaults).near).toBe('on');
        const game = definition.create({ players: players(3), settings: { ...defaults, near: 'on' }, random: () => 0.5 });
        expect(game.options.near).toBe(true);
    });
});
