import { describe, it, expect } from 'vitest';
import Game, { knockLimit, KNOCK_MAX } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];
const play = (seed) => {
    const game = new Game(players, { seed, target: 50, oklahoma: true });
    for (let i = 0; i < 6000 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        expect(runCpuStep(game, seat, PROFILES[seat === 0 ? 'strong' : 'normal'])).toBe(true);
    }
    return game;
};

describe('オクラホマ', () => {
    it('上札の点がノックの上限。A はジンのみ', () => {
        expect(knockLimit('AS')).toBe(0);
        expect(knockLimit('7H')).toBe(7);
        expect(knockLimit('KC')).toBe(10);
    });

    it('上限とスペードの2倍を、状態に出す。ふつうの遊び方には出さない', () => {
        const game = new Game(players, { seed: 1, oklahoma: true });
        expect(game.publicState().knockMax).toBe(knockLimit(game.upcard));
        expect(game.publicState().multiplier).toBe(game.upcard[1] === 'S' ? 2 : 1);
        const plain = new Game(players, { seed: 1 });
        expect(plain.publicState().knockMax).toBeUndefined();
        expect(plain.knockMax()).toBe(KNOCK_MAX);
    });

    it('CPU だけで最後まで進み、記録から再現できる', () => {
        const game = play(3);
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).players.map(p => p.score)).toEqual(game.players.map(p => p.score));
    });

    it('部屋で選べる', () => {
        const game = definition.create({ players, settings: { ...definition.settings.defaults(), oklahoma: 'on' }, random: () => 0.5 });
        expect(game.options.oklahoma).toBe(true);
    });
});
