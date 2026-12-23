import { describe, it, expect } from 'vitest';
import { jokerTap } from '../public/js/picks.js';

describe('ジョーカーの盤の押し方', () => {
    const detectives = { holmes: 0, watson: 5, toby: 1 };

    it('1マス先に別の刑事がいても、行き先にできる', () => {
        expect(jokerTap(detectives, { who: 'holmes' }, 1)).toEqual({ who: 'holmes', steps: 1 });
    });

    it('ほかのマスの刑事を押すと選び直す', () => {
        expect(jokerTap(detectives, { who: 'holmes', steps: 1 }, 5)).toEqual({ who: 'watson', steps: undefined });
        expect(jokerTap(detectives, {}, 1)).toEqual({ who: 'toby', steps: undefined });
    });

    it('同じマスの刑事は、押すたびに順に選ぶ', () => {
        const same = { holmes: 3, watson: 3, toby: 8 };
        expect(jokerTap(same, {}, 3).who).toBe('holmes');
        expect(jokerTap(same, { who: 'holmes' }, 3).who).toBe('watson');
        expect(jokerTap(same, { who: 'watson' }, 3).who).toBe('holmes');
    });
});
