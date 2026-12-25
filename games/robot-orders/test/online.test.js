import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('成績に付ける結果', () => {
    it('一部の人だけが同点で終わったら、その人たちの勝ち。ほかの人は負け', () => {
        const game = { isOver: () => true, winners: [0, 2], players: [{}, {}, {}] };
        expect(definition.result(game)).toEqual({ winners: [0, 2] });
    });
});
