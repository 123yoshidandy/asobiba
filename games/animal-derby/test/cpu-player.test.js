import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

describe('CPU', () => {
    it.each([2, 4, 6])('全員 CPU の%i人戦が、どの強さでも最後まで進み、記録から再現できる', (n) => {
        for (const profile of Object.values(PROFILES)) {
            for (let seed = 1; seed <= 3; seed++) {
                const game = new Game(players(n, true), { seed });
                for (let i = 0; i < 3000 && !game.isOver(); i++) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の最後の賭けや、次のダイスで、手を変えない（のぞかない）', () => {
        const a = makeGame(3, 7);
        const b = makeGame(3, 7);
        const first = a.turn;
        a.applyCommand(first, { type: 'final', animal: 0, kind: 'win' });
        b.applyCommand(first, { type: 'final', animal: 2, kind: 'win' });
        b.random = () => 0;
        for (const profile of Object.values(PROFILES)) {
            expect(chooseCpuCommand(a, a.turn, profile)).toEqual(chooseCpuCommand(b, b.turn, profile));
        }
    });

    it('古い名前は3段階に読み替え、知らない名前はふつうにする', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('random')).toBe('normal');
    });

    it('つよいは、ふつうに勝ち越し、ふつうは、やさしいに勝ち越す（4人）', () => {
        const a = runMatches({ games: 60, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.5);
        const b = runMatches({ games: 300, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.45);
    });
});
