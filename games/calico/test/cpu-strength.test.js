// 強さの順の対局は時間がかかるので、別のファイルにして並行して流す
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCommand, normalizeLevel } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { cellOf } from '../public/js/board.js';
import { playMatch, runMatches, MAX_STEPS } from '../scripts/cpu-match.mjs';
import { tileOf } from './helpers.js';

const two = () => [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('CPU どうしの試合', () => {
    it('ふつうは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 8, count: 2, levels: ['easy', 'normal'] });
        expect(r.finished).toBe(8);
        expect(r.wins[1]).toBeGreaterThanOrEqual(7);
    });

    it('つよいは、ふつうに勝ち越す（決まったシード）', () => {
        const r = runMatches({ games: 8, count: 2, levels: ['strong', 'normal'] });
        expect(r.finished).toBe(8);
        expect(r.wins[0]).toBeGreaterThanOrEqual(6);
    }, 120000);
});
