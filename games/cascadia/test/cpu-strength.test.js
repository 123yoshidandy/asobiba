// 強さの順の対局は時間がかかるので、別のファイルにして並行して流す
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCommand, legalPlacements, bestRotation, normalizeLevel } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { TILES } from '../public/js/tiles.js';
import { scoreEnv } from '../public/js/scoring.js';
import { playMatch, runMatches, MAX_STEPS, cardsFor } from '../scripts/cpu-match.mjs';

describe('CPU どうしの試合', () => {
    it('ふつうは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 10, count: 2, levels: ['easy', 'normal'] });
        expect(r.finished).toBe(10);
        expect(r.wins[1]).toBeGreaterThanOrEqual(9);
    });

    it('つよいは、ふつうに勝ち越す（決まったシード）', () => {
        const r = runMatches({ games: 10, count: 2, levels: ['strong', 'normal'] });
        expect(r.finished).toBe(10);
        expect(r.wins[0]).toBeGreaterThanOrEqual(7);
    }, 120000);
});
