import { describe, it, expect } from 'vitest';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { newGame, started } from './helpers.js';

describe('ヒント', () => {
    it('おすすめの操作だけで進められる', () => {
        const game = newGame([false, true], {});
        for (let step = 0; step < 30 && !game.isOver(); step++) {
            if (game.current === 0) {
                const command = suggest(game, 0);
                expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(true);
            } else runCpuStep(game);
        }
        expect(game.isOver() || game.ply > 0).toBe(true);
    }, 120000);

    it('人の番でなければ出さない', () => {
        const game = started([false, false]);
        expect(suggest(game, 1)).toBeNull();
    });
});
