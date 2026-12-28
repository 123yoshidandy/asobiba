// 強さの順の対局は時間がかかるので、別のファイルにして並行して流す
import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN, toBoard } from '../public/js/engine.js';
import { ATK, DEF, startBoard, cornersOf } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith } from './helpers.js';

const viewOf = (board, size, current) => createGameView(gameWith(board, { size, current }), current);

describe('CPU どうしの試合', () => {
    it('ふつうはやさしいに、つよいはふつうに、陣営を替えて勝ち越す', () => {
        const a = runMatches({ games: 6, a: 'normal', b: 'easy', size: 11 });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(5);
        const b = runMatches({ games: 4, a: 'strong', b: 'normal', size: 9 });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(3);
        expect(b.asAttacker.winsA).toBeGreaterThanOrEqual(1);
        expect(b.asDefender.winsA).toBeGreaterThanOrEqual(1);
    }, 300000);
});
