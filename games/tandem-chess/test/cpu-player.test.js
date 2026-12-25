import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, chooseCpuCommand, normalizeLevel, PROFILES, LEVELS } from '../public/js/cpu-player.js';
import { players, make, pieceCount } from './helpers.js';

const playOut = (game, profiles) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 300) {
        expect(runCpuStep(game, game.turn, profiles?.[game.turn % 2])).toBe(true);
        expect(pieceCount(game)).toBe(64);
    }
};

describe('CPU', () => {
    it('強さの id を読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('zzz')).toBe('normal');
    });

    it('どの強さでも終局まで指し、記録から再現できる', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game(players(true).map(p => ({ ...p, cpuLevel: level })), { seed: 7 });
            playOut(game);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).winnerTeam).toBe(game.winnerTeam);
        }
    });

    it('つよい組は、ふつうの組に勝つ', () => {
        const game = make({ seed: 3 });
        playOut(game, [PROFILES.strong, PROFILES.normal]);
        expect(game.winnerTeam).toBe(0);
    });

    it('同じ局面なら同じ手を選ぶ', () => {
        expect(chooseCpuCommand(make(), 0, PROFILES.strong)).toEqual(chooseCpuCommand(make(), 0, PROFILES.strong));
    });
});
