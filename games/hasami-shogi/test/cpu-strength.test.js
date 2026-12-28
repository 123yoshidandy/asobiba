// 強さの順の対局は時間がかかるので、別のファイルにして並行して流す
import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN } from '../public/js/engine.js';
import { FIRST, SECOND, startBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith } from './helpers.js';

const viewOf = (board, current, extra = {}) => {
    const game = gameWith(board, { current, ...extra });
    if (extra.captured) game.captured = extra.captured;
    return createGameView(game, current);
};

describe('CPU どうしの試合', () => {
    it('ふつうはやさしいに、つよいはふつうに、先手・後手を替えて勝ち越す', () => {
        const a = runMatches({ games: 6, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(5);
        const b = runMatches({ games: 2, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBe(2);
        expect(b.asFirst.winsA).toBeGreaterThanOrEqual(1);
        expect(b.asSecond.winsA).toBeGreaterThanOrEqual(1);
    }, 300000);
});
