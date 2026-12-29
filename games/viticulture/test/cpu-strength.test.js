// 強さの順の対局は時間がかかるので、別のファイルにして並行して流す
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, isCpuTurn, decide, normalizeLevel } from '../public/js/cpu-player.js';
import { playMatch, runMatches, MAX_STEPS } from '../scripts/cpu-match.mjs';
import { snapshot, toSummer, newGame, setHand, order } from './helpers.js';

describe('CPU どうしの試合', () => {
    it('ふつうは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 60, levels: ['easy', 'normal'] });
        expect(r.stuck).toBe(0);
        expect(r.wins[1]).toBeGreaterThan(55);
    });

    it('つよいは、ふつうに勝ち越す（固定シードの2人戦60試合）', () => {
        const r = runMatches({ games: 60, levels: ['strong', 'normal'], seedBase: 1 });
        expect(r.stuck).toBe(0);
        expect(r.wins[0] / r.finished).toBeGreaterThan(0.6);
    });
});

describe('人数ごとのつよい', () => {
    it.each([[3, 90, 0.62], [4, 60, 0.45]])('%i人：つよい1人は、ふつうに大きく勝ち越す（固定シード）', (count, games, least) => {
        const r = runMatches({ games, levels: ['strong', ...Array(count - 1).fill('normal')] });
        expect(r.stuck).toBe(0);
        expect(r.wins[0] / r.finished).toBeGreaterThan(least);
    });
});
