import { describe, it, expect } from 'vitest';
import { playMatch } from '../scripts/cpu-match.mjs';
import { decide, runCpuStep } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { KING, CHARIOT, CHO, HAN } from '../public/js/rules.js';
import { newGame, gameWith, boardOf, sq } from './helpers.js';

describe('CPU', () => {
    it('CPU どうしの対局は、並びから始めて終わる', () => {
        for (const levels of [['easy', 'easy'], ['normal', 'normal'], ['normal', 'easy']]) {
            const { game } = playMatch({ levels, seed: 3 });
            expect(game.isOver()).toBe(true);
            expect(game.winner).not.toBeNull();
        }
    });

    it('並びを選ぶ番でも打てる', () => {
        const game = newGame([true, true]);
        expect(runCpuStep(game)).toBe(true);
        expect(runCpuStep(game)).toBe(true);
        expect(game.phase).toBe('play');
    });

    it('つよいは、1手の詰みを指す', () => {
        const game = gameWith(boardOf([[KING, HAN, 0, 4], [KING, CHO, 8, 3], [CHARIOT, CHO, 5, 8], [CHARIOT, CHO, 1, 0]]));
        game.applyCommand(0, decide(createGameView(game, 0), 'strong'));
        expect(game.endReason).toBe('mate');
    });

    it('向かい合いで点が多ければ、受ける', () => {
        const game = gameWith(boardOf([[KING, CHO, 8, 4], [KING, HAN, 1, 4], [CHARIOT, HAN, 3, 0]]), { side: HAN });
        expect(decide(createGameView(game, 1), 'normal', null, { slip: false })).toEqual({ type: 'pass' });
    });
});
