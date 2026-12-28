import { describe, it, expect } from 'vitest';
import { runMatches } from '../scripts/cpu-match.mjs';

describe('CPU の強さ', () => {
    it('ふつうは、やさしい2人に勝ち越す（公平なら3分の1）', () => {
        const { wins, finished } = runMatches({ games: 900, levels: ['normal', 'easy', 'easy'] });
        expect(finished).toBe(900);
        expect(wins[0] / finished).toBeGreaterThan(0.42);
    });
});
