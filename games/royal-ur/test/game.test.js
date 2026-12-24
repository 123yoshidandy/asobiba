import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const make = (seed, pieces = 7) => new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, pieces });

describe('進行', () => {
    it.each([['easy', 4], ['normal', 7], ['strong', 4]])('CPU（%s・駒%i）だけで最後まで進み、記録からの再現で同じになる', (level, pieces) => {
        const game = make(pieces * 3, pieces);
        for (let i = 0; i < 5000 && !game.isOver(); i++) runCpuStep(game, PROFILES[level]);
        expect(game.isOver()).toBe(true);
        const { players, options, commands } = game.persist();
        const again = Game.replay(players, options, commands);
        expect(again.state).toEqual(game.state);
        expect(again.events).toEqual(game.events);
    });

    it('番でない人の操作は断り、状態を変えない', () => {
        const game = make(1);
        const before = JSON.stringify(game.state);
        expect(game.applyCommand(1 - game.current, { type: 'roll' })).toBe(false);
        expect(game.applyCommand(game.current, { type: 'move', piece: 0 })).toBe(false);
        expect(JSON.stringify(game.state)).toBe(before);
    });

    it('ビューにシードと操作の記録を入れない', () => {
        const game = make(2);
        game.applyCommand(game.current, { type: 'roll' });
        const text = JSON.stringify(createGameView(game, 0));
        expect(text).not.toContain('seed');
        expect(text).not.toContain('commands');
    });
});

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('?')).toBe('normal');
    });

    it('強い順に勝ち越す', () => {
        const rate = (profiles, games) => {
            const r = runMatches({ games, profiles, pieces: 4 });
            expect(r.stuck).toBe(0);
            return r.wins[0] / r.finished;
        };
        expect(rate(['strong', 'normal'], 200)).toBeGreaterThan(0.55);
        expect(rate(['normal', 'easy'], 100)).toBeGreaterThan(0.6);
        expect(rate(['easy', 'random'], 200)).toBeLessThan(0.85);
    });
});
