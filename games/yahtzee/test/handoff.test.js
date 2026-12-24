import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, playTurn } from './helpers.js';

const NO_KEEP = [false, false, false, false, false];
const make = (seed, n = 2, options = {}) => new Game(players(n), { seed, handoff: true, ...options });

describe('もらい目', () => {
    it('前の人の出目を1局に1度だけ、1投目の代わりにもらえる', () => {
        const game = make(1);
        expect(game.applyCommand(0, { type: 'take' })).toBe(false); // まだ前の出目がない
        game.applyCommand(0, { type: 'roll', keep: NO_KEEP });
        const dice = [...game.dice];
        game.applyCommand(0, { type: 'score', category: 'chance' });
        expect(createGameView(game, 1).take).toEqual(dice);
        expect(game.applyCommand(1, { type: 'take' })).toBe(true);
        expect(game.dice).toEqual(dice);
        expect(game.rollsLeft).toBe(2);
        expect(game.applyCommand(1, { type: 'take' })).toBe(false);
        game.applyCommand(1, { type: 'score', category: 'chance' });
        playTurn(game);
        expect(game.applyCommand(1, { type: 'take' })).toBe(false);
    });

    it('なしのとき・ひとりのときは使えず、設定にも残らない', () => {
        expect(new Game(players(2), { seed: 1 }).options.handoff).toBeUndefined();
        const solo = make(1, 1);
        expect(solo.options.handoff).toBeUndefined();
        playTurn(solo);
        expect(solo.applyCommand(0, { type: 'take' })).toBe(false);
    });

    it.each(['easy', 'normal', 'strong'])('%s の CPU で最後まで進み、記録から再現できる', (level) => {
        const game = make(7, 3, { triple: true });
        game.players.forEach(p => { p.isCPU = true; });
        for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level])).toBe(true);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(Game.replay(saved.players, saved.options, saved.commands).players).toEqual(game.players);
    });
});
