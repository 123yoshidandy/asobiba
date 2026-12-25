import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

describe('送る出来事', () => {
    it('対戦の途中は新しい16件だけ、始めからは全部を送る', () => {
        const game = new Game(Array.from({ length: 2 }, (_, i) => ({ name: `P${i + 1}`, isCPU: true })), { seed: 7 });
        for (let i = 0; i < 500 && game.events.length <= 20 && cpuActors(game).length; i++) runCpuStep(game, cpuActors(game)[0], PROFILES.easy);
        expect(game.events.length).toBeGreaterThan(16);
        const seqs = (since) => createGameView(game, 0, { since }).events.map(e => e.seq);
        expect(seqs(1)).toEqual(game.events.slice(-16).map(e => e.seq));
        expect(seqs(0)).toEqual(game.events.map(e => e.seq));
    });
});
