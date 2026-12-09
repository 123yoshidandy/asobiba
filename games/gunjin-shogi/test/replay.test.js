import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { players, snapshot } from './helpers.js';

// CPU どうしで最後まで（か手数の上限まで）打ち、記録から再現した状態と比べる
const play = (seed, levels, limit = 400) => {
    const game = new Game(levels.map((level, i) => ({ name: `P${i}`, isCPU: true, cpuLevel: level })), { seed });
    for (let i = 0; i < limit && !game.isOver(); i++) if (!runCpuStep(game)) break;
    return game;
};

describe('記録からの再現', () => {
    it.each([[1, ['normal', 'easy']], [2, ['easy', 'easy']], [3, ['strong', 'normal']]])('シード %i：記録から同じ状態を再現できる', (seed, levels) => {
        const game = play(seed, levels);
        expect(game.commands.length).toBeGreaterThan(2);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const replayed = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(replayed)).toBe(snapshot(game));
        expect(replayed.isOver()).toBe(game.isOver());
    });

    it('途中までの記録からでも再現でき、続きを打てる', () => {
        const game = play(5, ['normal', 'normal'], 12);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const replayed = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(replayed)).toBe(snapshot(game));
        expect(runCpuStep(replayed)).toBe(true);
    });

    it('同じシードからは、同じ先手になる', () => {
        expect(new Game(players(), { seed: 9 }).first).toBe(new Game(players(), { seed: 9 }).first);
    });

    it('通らない記録は、再現のときに例外にする', () => {
        const game = play(6, ['normal', 'normal'], 10);
        const saved = game.persist();
        saved.commands[saved.commands.length - 1].command = { type: 'move', from: 0, to: 1 };
        expect(() => Game.replay(saved.players, saved.options, saved.commands)).toThrow();
    });
});
